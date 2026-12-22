---
description: Mostra se o Mural está ligado nesta sessão e em que modo.
disable-model-invocation: true
allowed-tools: Bash(node "${CLAUDE_PLUGIN_ROOT}/scripts/sessao.mjs" *)
---

O membro digitou este comando. Resultado da trava local do Mural para esta sessão:

!`node "${CLAUDE_PLUGIN_ROOT}/scripts/sessao.mjs" estado ${CLAUDE_SESSION_ID} "${CLAUDE_PLUGIN_DATA}"`

Repita ao membro, em uma frase, o resultado acima. Não faça mais nada por causa deste comando.
