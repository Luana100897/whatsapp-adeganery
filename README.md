# whatsapp-adeganery

Bot de atendimento automatico no WhatsApp para pedidos.

## O que ele faz
- Mostra menu automatico de produtos.
- Recebe quantidade por item.
- Pergunta se e ENTREGA ou RETIRADA.
- Se for entrega, coleta endereco e soma taxa fixa de entrega (R$ 5,00).
- Fecha pedido sem atendimento humano.
- Gera codigo de pedido para acompanhamento.
- Cliente acompanha pelo comando `STATUS`.
- Voce pode atualizar status por endpoint admin (`recebido`, `em preparo`, `a caminho`, `entregue`).
- Envia resumo automatico do pedido para o numero do vendedor (`SELLER_NOTIFY_PHONE`), sem precisar abrir conversa.

## Requisitos
- Node.js 18+
- Conta Meta Developers com WhatsApp Cloud API ativa

## Configuracao
1. Copie o arquivo de exemplo:
   `cp .env.example .env`
2. Preencha no `.env`:
   - `VERIFY_TOKEN`
   - `WHATSAPP_TOKEN`
   - `PHONE_NUMBER_ID`
   - `DELIVERY_FEE` (padrao 5)
   - `ADMIN_TOKEN`
   - `SELLER_NOTIFY_PHONE` (numero do vendedor em formato internacional, ex: 5511999999999)

## Rodar localmente
- `npm install`
- `node index.js`

## Webhook no Meta
- URL de verificacao: `https://SEU_DOMINIO/webhook`
- Token de verificacao: mesmo valor de `VERIFY_TOKEN`
- Assinar evento de mensagens

## Comandos do cliente no WhatsApp
- `OI` ou `MENU`
- Escolher produto por numero
- Informar quantidade
- `FINALIZAR`
- `STATUS`
- `STATUS CODIGO_DO_PEDIDO`
- `CANCELAR`

## Endpoints admin
Todos exigem header `x-admin-token: SEU_ADMIN_TOKEN`

- `GET /admin/orders`
  Lista pedidos em memoria.

- `GET /admin/orders/summary`
  Lista somente resumo pronto para operacao:
  produto, quantidade, total, entrega/retirada, endereco, pagamento e status.

- `PATCH /admin/orders/:id/status`
  Body JSON:
  `{ "status": "PREPARO" }`

  Status aceitos:
  - `RECEBIDO`
  - `PREPARO`
  - `A_CAMINHO`
  - `ENTREGUE`

Quando o status muda, o cliente recebe atualizacao automatica no WhatsApp.
