---
description: Mostra de quais equipes do Mural o membro faz parte neste computador e a qual delas esta sessão está ligada.
disable-model-invocation: true
allowed-tools: Bash(node "${CLAUDE_PLUGIN_ROOT}/scripts/sessao.mjs" *)
---

O membro digitou este comando. Resultado local, sem contato com o servidor:

!`node "${CLAUDE_PLUGIN_ROOT}/scripts/sessao.mjs" equipes ${CLAUDE_SESSION_ID} "${CLAUDE_PLUGIN_DATA}"`

Repita ao membro o resultado acima, com as equipes em lista. Não faça mais nada por causa deste comando.
