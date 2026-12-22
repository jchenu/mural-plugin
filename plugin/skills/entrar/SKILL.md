---
description: Entra na equipe do Mural com o código de convite recebido do administrador.
disable-model-invocation: true
allowed-tools: Bash(node "${CLAUDE_PLUGIN_ROOT}/scripts/sessao.mjs" *)
---

O membro digitou este comando para entrar na equipe. Registro local do pedido:

!`node "${CLAUDE_PLUGIN_ROOT}/scripts/sessao.mjs" pedir-entrada ${CLAUDE_SESSION_ID} "${CLAUDE_PLUGIN_DATA}"`

Código de convite que o membro digitou: $ARGUMENTS

1. Se não veio código, peça ao membro que repita o comando com o código e pare.
2. Chame uma única vez a ferramenta `entrar_na_equipe` do Mural, com o código exatamente como o membro digitou.
3. Repita ao membro o resultado em uma ou duas frases.

Não tente de novo se falhar, não procure o token e não leia arquivos por causa deste comando.
