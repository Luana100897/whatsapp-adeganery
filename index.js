const express = require('express');
const axios = require('axios');
require('dotenv').config();

const app = express();
app.use(express.json());

const {
  PORT = 3000,
  VERIFY_TOKEN,
  WHATSAPP_TOKEN,
  PHONE_NUMBER_ID,
  DELIVERY_FEE = 5,
  ADMIN_TOKEN,
  SELLER_NOTIFY_PHONE,
} = process.env;

const sessions = new Map();
const orders = new Map();
const lastOrderByUser = new Map();

const catalog = {
  '1': { name: 'Racao Premium 10kg', price: 149.9 },
  '2': { name: 'Areia Higienica 12kg', price: 64.9 },
  '3': { name: 'Shampoo Pet 500ml', price: 29.9 },
};

const statusConfig = {
  RECEBIDO: { label: 'recebido', eta: '50-70 min' },
  PREPARO: { label: 'em preparo', eta: '40-60 min' },
  A_CAMINHO: { label: 'a caminho', eta: '10-25 min' },
  ENTREGUE: { label: 'entregue', eta: 'concluido' },
};

function buildMenuText() {
  const lines = [
    'Oi! Bem-vinda a Casa Bia Pet.',
    'Digite o numero do produto:',
  ];

  for (const [id, product] of Object.entries(catalog)) {
    lines.push(`${id} - ${product.name} (${brl(product.price)})`);
  }

  lines.push('');
  lines.push('Comandos:');
  lines.push('MENU - Ver menu novamente');
  lines.push('FINALIZAR - Fechar pedido');
  lines.push('STATUS - Acompanhar ultimo pedido');
  lines.push('STATUS CODIGO - Acompanhar pedido por codigo');
  lines.push('CANCELAR - Cancelar atendimento');
  return lines.join('\n');
}

function getSession(user) {
  if (!sessions.has(user)) {
    sessions.set(user, {
      step: 'menu',
      items: [],
      pendingProduct: null,
      deliveryType: '',
      address: '',
      payment: '',
    });
  }
  return sessions.get(user);
}

function brl(value) {
  return value.toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  });
}

function getItemsTotal(items) {
  return items.reduce((acc, item) => acc + item.unitPrice * item.quantity, 0);
}

function getDeliveryFee(deliveryType) {
  return deliveryType === 'ENTREGA' ? Number(DELIVERY_FEE) : 0;
}

function buildOrderSummary(order) {
  const itemsText = order.items
    .map(
      (item, i) =>
        `${i + 1}. ${item.name} x${item.quantity} - ${brl(item.unitPrice * item.quantity)}`,
    )
    .join('\n');

  const lines = [
    `Pedido ${order.id} confirmado com sucesso.`,
    '',
    'Itens:',
    itemsText,
    '',
    `Subtotal: ${brl(order.itemsTotal)}`,
    `Taxa de entrega: ${brl(order.deliveryFee)}`,
    `Total: ${brl(order.total)}`,
    `Tipo: ${order.deliveryType}`,
    `Endereco: ${order.deliveryType === 'ENTREGA' ? order.address : 'Retirada na loja'}`,
    `Pagamento: ${order.payment}`,
    `Status: ${statusConfig[order.status].label}`,
    `Previsao: ${statusConfig[order.status].eta}`,
    '',
    `Para acompanhar: STATUS ${order.id}`,
  ];

  return lines.join('\n');
}

function buildStatusText(order) {
  return [
    `Pedido ${order.id}`,
    `Status: ${statusConfig[order.status].label}`,
    `Previsao: ${statusConfig[order.status].eta}`,
    `Total: ${brl(order.total)}`,
    order.deliveryType === 'ENTREGA' ? `Endereco: ${order.address}` : 'Retirada na loja',
  ].join('\n');
}

function buildSellerDigest(order) {
  const itemsText = order.items
    .map((item) => `${item.name} x${item.quantity}`)
    .join(', ');

  return [
    `NOVO PEDIDO ${order.id}`,
    `Cliente: ${order.customerPhone}`,
    `Itens: ${itemsText}`,
    `Total: ${brl(order.total)}`,
    `Tipo: ${order.deliveryType}`,
    order.deliveryType === 'ENTREGA' ? `Endereco: ${order.address}` : 'Retirada na loja',
    `Pagamento: ${order.payment}`,
    `Status: ${statusConfig[order.status].label}`,
  ].join('\n');
}

function createOrderId() {
  return `CBP-${Date.now().toString().slice(-6)}`;
}

function createOrder(from, session) {
  const itemsTotal = getItemsTotal(session.items);
  const deliveryFee = getDeliveryFee(session.deliveryType);
  const total = itemsTotal + deliveryFee;

  const order = {
    id: createOrderId(),
    customerPhone: from,
    items: session.items,
    deliveryType: session.deliveryType,
    address: session.address,
    payment: session.payment,
    itemsTotal,
    deliveryFee,
    total,
    status: 'RECEBIDO',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  orders.set(order.id, order);
  lastOrderByUser.set(from, order.id);
  return order;
}

async function sendMessage(to, text) {
  if (!WHATSAPP_TOKEN || !PHONE_NUMBER_ID) {
    console.log(`[DRY-RUN] Mensagem para ${to}: ${text}`);
    return;
  }

  await axios.post(
    `https://graph.facebook.com/v22.0/${PHONE_NUMBER_ID}/messages`,
    {
      messaging_product: 'whatsapp',
      to,
      type: 'text',
      text: { body: text },
    },
    {
      headers: {
        Authorization: `Bearer ${WHATSAPP_TOKEN}`,
        'Content-Type': 'application/json',
      },
    },
  );
}

async function handleStatusCommand(from, rawText) {
  const parts = rawText.trim().split(/\s+/);
  const requestedId = parts.length > 1 ? parts[1].toUpperCase() : null;
  const orderId = requestedId || lastOrderByUser.get(from);

  if (!orderId || !orders.has(orderId)) {
    await sendMessage(from, 'Nao encontrei pedido para acompanhar. Envie OI para iniciar um novo pedido.');
    return;
  }

  const order = orders.get(orderId);
  if (order.customerPhone !== from) {
    await sendMessage(from, 'Pedido nao encontrado para este numero.');
    return;
  }

  await sendMessage(from, buildStatusText(order));
}

async function handleUserMessage(from, incomingText) {
  const text = (incomingText || '').trim();
  const cmd = text.toUpperCase();
  const session = getSession(from);

  if (cmd.startsWith('STATUS')) {
    await handleStatusCommand(from, text);
    return;
  }

  if (cmd === 'CANCELAR') {
    sessions.delete(from);
    await sendMessage(from, 'Atendimento cancelado. Envie OI para comecar novamente.');
    return;
  }

  if (cmd === 'MENU' || cmd === 'OI') {
    session.step = 'menu';
    await sendMessage(from, buildMenuText());
    return;
  }

  if (session.step === 'menu' || session.step === 'add_more') {
    if (cmd === 'FINALIZAR') {
      if (!session.items.length) {
        await sendMessage(from, 'Voce ainda nao adicionou itens.\n\n' + buildMenuText());
        session.step = 'menu';
        return;
      }

      session.step = 'delivery_type';
      await sendMessage(from, 'Voce quer ENTREGA ou RETIRADA?');
      return;
    }

    if (!catalog[text]) {
      await sendMessage(from, `Opcao invalida.\n\n${buildMenuText()}`);
      return;
    }

    session.pendingProduct = catalog[text];
    session.step = 'quantity';
    await sendMessage(from, `Qual a quantidade de ${catalog[text].name}? Digite um numero.`);
    return;
  }

  if (session.step === 'quantity') {
    const quantity = Number.parseInt(text, 10);
    if (!Number.isInteger(quantity) || quantity <= 0) {
      await sendMessage(from, 'Quantidade invalida. Digite um numero inteiro maior que zero.');
      return;
    }

    session.items.push({
      name: session.pendingProduct.name,
      unitPrice: session.pendingProduct.price,
      quantity,
    });

    session.pendingProduct = null;
    session.step = 'add_more';
    await sendMessage(from, 'Item adicionado. Digite outro numero para mais itens ou FINALIZAR.');
    return;
  }

  if (session.step === 'delivery_type') {
    if (!['ENTREGA', 'RETIRADA'].includes(cmd)) {
      await sendMessage(from, 'Opcao invalida. Digite ENTREGA ou RETIRADA.');
      return;
    }

    session.deliveryType = cmd;

    if (cmd === 'ENTREGA') {
      session.step = 'address';
      await sendMessage(
        from,
        `Taxa de entrega fixa: ${brl(Number(DELIVERY_FEE))}.\nInforme o endereco (rua, numero, bairro e referencia).`,
      );
      return;
    }

    session.address = 'Retirada na loja';
    session.step = 'payment';
    await sendMessage(from, 'Forma de pagamento: PIX, CARTAO ou DINHEIRO?');
    return;
  }

  if (session.step === 'address') {
    session.address = text;
    session.step = 'payment';
    await sendMessage(from, 'Forma de pagamento: PIX, CARTAO ou DINHEIRO?');
    return;
  }

  if (session.step === 'payment') {
    const payment = cmd;
    if (!['PIX', 'CARTAO', 'DINHEIRO'].includes(payment)) {
      await sendMessage(from, 'Forma invalida. Digite: PIX, CARTAO ou DINHEIRO.');
      return;
    }

    session.payment = payment;
    const order = createOrder(from, session);
    await sendMessage(from, buildOrderSummary(order));
    if (SELLER_NOTIFY_PHONE) {
      try {
        await sendMessage(SELLER_NOTIFY_PHONE, buildSellerDigest(order));
      } catch (error) {
        console.error('Erro ao notificar vendedor:', error.response?.data || error.message);
      }
    }

    sessions.delete(from);
    return;
  }

  session.step = 'menu';
  await sendMessage(from, buildMenuText());
}

function checkAdminAuth(req, res) {
  if (!ADMIN_TOKEN) {
    res.status(500).json({ error: 'ADMIN_TOKEN nao configurado no servidor.' });
    return false;
  }

  const token = req.headers['x-admin-token'];
  if (token !== ADMIN_TOKEN) {
    res.status(401).json({ error: 'Nao autorizado.' });
    return false;
  }

  return true;
}

app.get('/webhook', (req, res) => {
  const mode = req.query['hub.mode'];
  const token = req.query['hub.verify_token'];
  const challenge = req.query['hub.challenge'];

  if (mode === 'subscribe' && token === VERIFY_TOKEN) {
    return res.status(200).send(challenge);
  }

  return res.sendStatus(403);
});

app.post('/webhook', async (req, res) => {
  try {
    const entry = req.body?.entry?.[0];
    const change = entry?.changes?.[0];
    const message = change?.value?.messages?.[0];

    if (!message || message.type !== 'text') {
      return res.sendStatus(200);
    }

    const from = message.from;
    const text = message.text?.body || '';

    await handleUserMessage(from, text);
    return res.sendStatus(200);
  } catch (error) {
    console.error('Erro no webhook:', error.response?.data || error.message);
    return res.sendStatus(200);
  }
});

app.get('/admin/orders', (req, res) => {
  if (!checkAdminAuth(req, res)) return;

  const data = Array.from(orders.values()).sort((a, b) =>
    a.createdAt < b.createdAt ? 1 : -1,
  );

  res.json({ orders: data });
});

app.get('/admin/orders/summary', (req, res) => {
  if (!checkAdminAuth(req, res)) return;

  const summary = Array.from(orders.values())
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1))
    .map((order) => ({
      id: order.id,
      cliente: order.customerPhone,
      itens: order.items.map((item) => `${item.name} x${item.quantity}`),
      total: brl(order.total),
      entrega: order.deliveryType,
      endereco: order.deliveryType === 'ENTREGA' ? order.address : 'Retirada na loja',
      pagamento: order.payment,
      status: statusConfig[order.status].label,
      previsao: statusConfig[order.status].eta,
      criadoEm: order.createdAt,
    }));

  res.json({ summary });
});

app.patch('/admin/orders/:id/status', async (req, res) => {
  if (!checkAdminAuth(req, res)) return;

  const id = req.params.id.toUpperCase();
  const nextStatus = String(req.body?.status || '').toUpperCase();

  if (!orders.has(id)) {
    return res.status(404).json({ error: 'Pedido nao encontrado.' });
  }

  if (!statusConfig[nextStatus]) {
    return res.status(400).json({ error: 'Status invalido.' });
  }

  const order = orders.get(id);
  order.status = nextStatus;
  order.updatedAt = new Date().toISOString();
  orders.set(id, order);

  await sendMessage(
    order.customerPhone,
    `Atualizacao do pedido ${order.id}: ${statusConfig[nextStatus].label}. Previsao: ${statusConfig[nextStatus].eta}.`,
  );

  return res.json({ ok: true, order });
});

app.get('/health', (_req, res) => {
  res.json({ ok: true });
});

app.listen(PORT, () => {
  console.log(`Servidor rodando na porta ${PORT}`);
});
