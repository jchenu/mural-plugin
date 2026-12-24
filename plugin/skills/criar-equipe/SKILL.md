---
description: Cria uma equipe nova no Mural, com o membro como administrador dela. Só para quem já é administrador de alguma equipe.
disable-model-invocation: true
allowed-tools: Bash(node "${CLAUDE_PLUGIN_ROOT}/scripts/sessao.mjs" *)
---

O membro digitou este comando para criar uma equipe. Registro local do pedido:

!`node "${CLAUDE_PLUGIN_ROOT}/scripts/sessao.mjs" pedir-criacao ${CLAUDE_SESSION_ID} "${CLAUDE_PLUGIN_DATA}"`

Nome da equipe que o membro digitou: $ARGUMENTS

1. Se não veio nome, peça ao membro que repita o comando com o nome e pare.
2. Chame uma única vez a ferramenta `criar_equipe` do Mural, com o nome exatamente como o membro digitou.
3. Repita ao membro o resultado em uma ou duas frases, incluindo como ligar uma sessão à equipe nova.

Não tente de novo se falhar, não procure o token e não leia arquivos por causa deste comando.
