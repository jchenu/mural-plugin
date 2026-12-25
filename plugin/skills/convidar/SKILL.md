---
description: Administrador convida uma pessoa para a equipe do Mural e recebe um código de uso único para enviar a ela.
disable-model-invocation: true
---

O administrador pediu para convidar esta pessoa para a equipe: $ARGUMENTS

1. Se não veio nome, pergunte o nome e pare.
2. Chame a ferramenta `convidar_membro` do Mural com esse nome.
3. Mostre ao administrador o código exatamente como veio, num bloco de código, e a data em que vence. Diga que o código vale uma vez e que é para enviar só à pessoa convidada.
4. Mostre também, num bloco pronto para copiar, o recado para a pessoa, com estes passos nesta ordem, cada comando numa linha só dele, trocando NOME, EQUIPE, CÓDIGO e DATA pelos valores reais:

```text
NOME, te convidei para a equipe "EQUIPE" no Mural.
Precisa do Node 20 ou mais novo no computador.
No Claude Code, digite um comando de cada vez:
1. /plugin marketplace add jchenu/mural-plugin
2. /plugin install mural@mural-equipe
3. Feche e reabra o aplicativo.
4. /mural:entrar CÓDIGO
5. Na sessão que quiser compartilhar com a equipe: /mural:compartilhar EQUIPE
O código vale uma vez e vence em DATA.
```

Não use o código você mesmo nem o repita em outro lugar. Se a ferramenta for negada ou recusada, diga o motivo e pare.
