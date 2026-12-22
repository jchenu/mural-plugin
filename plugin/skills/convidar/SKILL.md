---
description: Administrador convida uma pessoa para a equipe do Mural e recebe um código de uso único para enviar a ela.
disable-model-invocation: true
---

O administrador pediu para convidar esta pessoa para a equipe: $ARGUMENTS

1. Se não veio nome, pergunte o nome e pare.
2. Chame a ferramenta `convidar_membro` do Mural com esse nome.
3. Mostre ao administrador o código exatamente como veio, num bloco de código, e a data em que vence. Diga que o código vale uma vez e que é para enviar só à pessoa convidada.
4. Mostre também, pronto para copiar, o recado para a pessoa: instalar o plugin do Mural no Claude Code e digitar `/mural:entrar` seguido do código.

Não use o código você mesmo nem o repita em outro lugar. Se a ferramenta for negada ou recusada, diga o motivo e pare.
