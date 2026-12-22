---
description: Liga o Mural NESTA sessão em modo compartilhado (lê o quadro da equipe e publica nele). Só o membro liga.
disable-model-invocation: true
allowed-tools: Bash(node "${CLAUDE_PLUGIN_ROOT}/scripts/sessao.mjs" *)
---

O membro digitou este comando. Resultado da trava local do Mural para esta sessão:

!`node "${CLAUDE_PLUGIN_ROOT}/scripts/sessao.mjs" compartilhar ${CLAUDE_SESSION_ID} "${CLAUDE_PLUGIN_DATA}"`

Repita ao membro, em uma frase, o resultado acima. Não faça mais nada por causa deste comando.
