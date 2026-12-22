// Estado local da trava de sessão. Tudo aqui é arquivo na máquina do membro: este módulo
// não fala com a rede, e nenhum outro script do plugin fala com o servidor sem passar por ele.
//
// sessoes/<id>.json  -> a sessão que o membro ligou, e em que modo
// passes/<hash>.<id> -> liberação de UMA chamada de ferramenta, escrita pelo gancho e gasta pela ponte
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";

export const MODOS = ["compartilhada", "consulta"];
export const VALIDADE_DO_PASSE_MS = 60_000;

export function pastaDeDados() {
  return process.env.MURAL_DADOS || process.env.CLAUDE_PLUGIN_DATA || path.join(homedir(), ".mural-equipe");
}

// O id vira nome de arquivo: só aceita o que não consegue sair da pasta.
export function idValido(id) {
  return typeof id === "string" && /^[A-Za-z0-9_-]{8,128}$/.test(id);
}

function arquivoDaSessao(id) {
  return path.join(pastaDeDados(), "sessoes", `${id}.json`);
}

/** Modo da sessão, ou null quando o membro não a ligou (o padrão de toda sessão). */
export function modoDaSessao(id) {
  if (!idValido(id)) return null;
  try {
    const dados = JSON.parse(readFileSync(arquivoDaSessao(id), "utf8"));
    return MODOS.includes(dados.modo) ? dados.modo : null;
  } catch {
    return null;
  }
}

export function ligarSessao(id, modo) {
  if (!idValido(id)) throw new Error("Identificador de sessão inválido");
  if (!MODOS.includes(modo)) throw new Error("Modo inválido");
  mkdirSync(path.dirname(arquivoDaSessao(id)), { recursive: true, mode: 0o700 });
  writeFileSync(arquivoDaSessao(id), JSON.stringify({ modo, desde: new Date().toISOString() }), { mode: 0o600 });
}

export function desligarSessao(id) {
  if (!idValido(id)) return false;
  const existia = modoDaSessao(id) !== null;
  rmSync(arquivoDaSessao(id), { force: true });
  return existia;
}

function canonico(valor) {
  if (Array.isArray(valor)) return valor.map(canonico);
  if (valor && typeof valor === "object") {
    return Object.fromEntries(Object.keys(valor).sort().map((chave) => [chave, canonico(valor[chave])]));
  }
  return valor;
}

/** A mesma chamada (ferramenta + argumentos) dá o mesmo resumo, qualquer que seja a ordem das chaves. */
export function resumoDaChamada(ferramenta, argumentos) {
  return createHash("sha256").update(JSON.stringify([ferramenta, canonico(argumentos ?? {})])).digest("hex");
}

function pastaDosPasses() {
  return path.join(pastaDeDados(), "passes");
}

function listarPasses() {
  try {
    return readdirSync(pastaDosPasses());
  } catch {
    return [];
  }
}

function limparPassesVencidos(agora) {
  for (const nome of listarPasses()) {
    const arquivo = path.join(pastaDosPasses(), nome);
    try {
      if (agora - statSync(arquivo).mtimeMs > VALIDADE_DO_PASSE_MS) rmSync(arquivo, { force: true });
    } catch {
      // outro processo já removeu
    }
  }
}

/** Escrito pelo gancho quando a sessão está ligada: libera uma chamada, por um minuto. */
export function emitirPasse(ferramenta, argumentos, idDaChamada) {
  const agora = Date.now();
  mkdirSync(pastaDosPasses(), { recursive: true, mode: 0o700 });
  limparPassesVencidos(agora);
  const sufixo = createHash("sha256").update(String(idDaChamada ?? agora)).digest("hex").slice(0, 16);
  writeFileSync(path.join(pastaDosPasses(), `${resumoDaChamada(ferramenta, argumentos)}.${sufixo}`), "", { mode: 0o600 });
}

/** Gasto pela ponte: devolve true uma única vez por passe válido. Sem passe, a chamada não sai. */
export function gastarPasse(ferramenta, argumentos) {
  const agora = Date.now();
  const prefixo = resumoDaChamada(ferramenta, argumentos) + ".";
  for (const nome of listarPasses()) {
    if (!nome.startsWith(prefixo)) continue;
    const arquivo = path.join(pastaDosPasses(), nome);
    try {
      const valido = agora - statSync(arquivo).mtimeMs <= VALIDADE_DO_PASSE_MS;
      rmSync(arquivo);
      if (valido) return true;
    } catch {
      // outra chamada gastou este passe primeiro; tenta o próximo
    }
  }
  return false;
}

// Pedido de entrada na equipe: nasce quando o membro digita /mural:entrar e libera UMA chamada
// de entrar_na_equipe nesta sessão, por poucos minutos. Sem ele, ninguém troca o token do membro.
export const VALIDADE_DO_PEDIDO_DE_ENTRADA_MS = 5 * 60_000;

function arquivoDoPedidoDeEntrada(id) {
  return path.join(pastaDeDados(), "entradas", id);
}

export function pedirEntrada(id) {
  if (!idValido(id)) throw new Error("Identificador de sessão inválido");
  mkdirSync(path.dirname(arquivoDoPedidoDeEntrada(id)), { recursive: true, mode: 0o700 });
  writeFileSync(arquivoDoPedidoDeEntrada(id), "", { mode: 0o600 });
}

export function gastarPedidoDeEntrada(id) {
  if (!idValido(id)) return false;
  const arquivo = arquivoDoPedidoDeEntrada(id);
  try {
    const valido = Date.now() - statSync(arquivo).mtimeMs <= VALIDADE_DO_PEDIDO_DE_ENTRADA_MS;
    rmSync(arquivo);
    return valido;
  } catch {
    return false;
  }
}
