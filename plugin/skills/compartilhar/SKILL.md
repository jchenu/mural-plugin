---
description: Liga o Mural NESTA sessão em modo compartilhado com uma equipe (lê o quadro dela e publica nele). Só o membro liga. Com mais de uma equipe, diga o nome.
disable-model-invocation: true
allowed-tools: Bash(node "${CLAUDE_PLUGIN_ROOT}/scripts/sessao.mjs" *)
---

O membro digitou este comando. Resultado da trava local do Mural para esta sessão:

!`node "${CLAUDE_PLUGIN_ROOT}/scripts/sessao.mjs" compartilhar ${CLAUDE_SESSION_ID} "${CLAUDE_PLUGIN_DATA}" "$ARGUMENTS"`

Repita ao membro, em uma ou duas frases, o resultado acima. Não faça mais nada por causa deste comando.
