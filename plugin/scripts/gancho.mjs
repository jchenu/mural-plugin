// Gancho PreToolUse do Mural. Roda na máquina do membro e nunca fala com a rede.
//
// 1. Ferramenta do Mural: só passa em sessão que o membro ligou. Passando, deixa um passe
//    para a ponte; sem passe a ponte recusa, então gancho desligado significa Mural fechado.
// 2. Bash, Write e Edit: o Claude não pode ligar a sessão por conta própria, nem mexer no
//    estado da trava. Só o membro liga, digitando o comando.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { emitirPasse, gastarPedidoDeCriacao, gastarPedidoDeEntrada, modoDaSessao, pastaDeDados } from "./estado.mjs";

import { motivoParaBarrar } from "./filtro.mjs";

export const PREFIXO_DAS_FERRAMENTAS = "mcp__plugin_mural_mural__";

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const RAIZ_INSTALADA = path.resolve(AQUI, "..");

// Em modo só consulta passa apenas o que está declarado como não publicador; o desconhecido é negado.
function ferramentasQueNaoPublicam() {
  try {
    const lista = JSON.parse(readFileSync(path.join(AQUI, "..", "ferramentas.json"), "utf8"));
    return new Set(lista.filter((f) => f._meta?.["mural/publica"] === false).map((f) => f.name));
  } catch {
    return new Set();
  }
}

function negar(motivo) {
  return { hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: motivo } };
}

/** Decide sobre um evento PreToolUse. Devolve o JSON de negação, ou null para seguir o fluxo normal. */
export function decidir(evento) {
  const ferramenta = String(evento?.tool_name ?? "");

  if (ferramenta.startsWith(PREFIXO_DAS_FERRAMENTAS)) {
    const nome = ferramenta.slice(PREFIXO_DAS_FERRAMENTAS.length);
    // Entrar na equipe vem antes de qualquer sessão ligada, mas só vale logo após o comando do membro.
    if (nome === "entrar_na_equipe") {
      if (!gastarPedidoDeEntrada(evento.session_id)) {
        return negar("Entrar na equipe só acontece quando o membro digita /mural:entrar seguido do código de convite. Não tente de novo nem contorne.");
      }
      emitirPasse(nome, evento.tool_input, evento.tool_use_id, evento.session_id);
      return null;
    }
    // Criar equipe grava um token novo: mesma regra, só logo após o comando do membro.
    if (nome === "criar_equipe") {
      if (!gastarPedidoDeCriacao(evento.session_id)) {
        return negar("Criar uma equipe só acontece quando o membro digita /mural:criar-equipe seguido do nome. Não tente de novo nem contorne.");
      }
      emitirPasse(nome, evento.tool_input, evento.tool_use_id, evento.session_id);
      return null;
    }
    const modo = modoDaSessao(evento.session_id);
    if (modo === null) {
      return negar(
        "Esta sessão não está compartilhada com a equipe, então o Mural não pode ser usado aqui. " +
          "Não tente de novo nem contorne: só o membro liga o Mural, digitando /mural:compartilhar ou /mural:consultar.",
      );
    }
    const publica = !ferramentasQueNaoPublicam().has(nome);
    if (modo === "consulta" && publica) {
      return negar("Esta sessão está em modo só consulta: lê o Mural, mas não publica. Para publicar, o membro digita /mural:compartilhar.");
    }
    if (publica) {
      const motivo = motivoParaBarrar(evento.tool_input);
      if (motivo) {
        return negar(
          `Publicação barrada pelo filtro local do Mural: ${motivo}. Nada foi enviado. ` +
            "Reescreva como um resumo curto do trabalho, sem esse conteúdo, e avise o membro de que a primeira versão foi barrada.",
        );
      }
    }
    emitirPasse(nome, evento.tool_input, evento.tool_use_id, evento.session_id);
    return null;
  }

  const MOTIVO = "O estado do Mural só muda por comando digitado pelo membro (/mural:compartilhar, /mural:consultar, /mural:parar, /mural:entrar, /mural:criar-equipe).";
  // Onde ficam o estado da trava, o token e a cópia instalada do plugin.
  const guardados = [RAIZ_INSTALADA, pastaDeDados(), "plugins/data/mural", "plugins/cache/mural-equipe", ".config/mural-equipe"];
  const texto = JSON.stringify(evento.tool_input ?? {});
  if (ferramenta === "Bash") {
    // Num comando, qualquer menção aos scripts da trava é negada, esteja a cópia onde estiver.
    if ([...guardados, "scripts/sessao.mjs", "scripts/estado.mjs"].some((alvo) => texto.includes(alvo))) return negar(MOTIVO);
  } else if (ferramenta === "Write" || ferramenta === "Edit" || ferramenta === "NotebookEdit") {
    // Em arquivo, só os lugares guardados: quem desenvolve o Mural edita os fontes em outra pasta.
    if (guardados.some((alvo) => texto.includes(alvo))) return negar(MOTIVO);
  }
  return null;
}

function lerEntrada() {
  try {
    return JSON.parse(readFileSync(0, "utf8"));
  } catch {
    return null;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const evento = lerEntrada();
  // Entrada ilegível numa ferramenta do Mural não gera passe: a ponte recusa.
  const decisao = evento ? decidir(evento) : null;
  if (decisao) process.stdout.write(JSON.stringify(decisao));
}
