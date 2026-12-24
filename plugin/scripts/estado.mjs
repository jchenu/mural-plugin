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

/** O que está anotado sobre a sessão ligada, ou null quando o membro não a ligou. */
export function lerSessao(id) {
  if (!idValido(id)) return null;
  try {
    const dados = JSON.parse(readFileSync(arquivoDaSessao(id), "utf8"));
    return MODOS.includes(dados.modo) ? dados : null;
  } catch {
    return null;
  }
}

/** Modo da sessão, ou null quando o membro não a ligou (o padrão de toda sessão). */
export function modoDaSessao(id) {
  return lerSessao(id)?.modo ?? null;
}

function gravarSessao(id, dados) {
  mkdirSync(path.dirname(arquivoDaSessao(id)), { recursive: true, mode: 0o700 });
  writeFileSync(arquivoDaSessao(id), JSON.stringify(dados), { mode: 0o600 });
}

/** Liga a sessão a UMA equipe. `equipe` é o nome dela; sem nome, vale a equipe padrão do membro. */
export function ligarSessao(id, modo, equipe) {
  if (!idValido(id)) throw new Error("Identificador de sessão inválido");
  if (!MODOS.includes(modo)) throw new Error("Modo inválido");
  const anterior = lerSessao(id) ?? {};
  const nova = typeof equipe === "string" && equipe.trim() ? equipe.trim() : null;
  // Trocar de modo na mesma equipe não apaga o que a sessão anotou; trocar de equipe apaga.
  const base = (anterior.equipe ?? null) === nova ? anterior : {};
  gravarSessao(id, { ...base, modo, equipe: nova, desde: new Date().toISOString() });
}

/**
 * Anota algo na sessão ligada (frentes que ela publicou, hora do último resumo). Nunca liga uma
 * sessão: se o membro não a ligou, não faz nada e devolve false.
 */
export function anotarNaSessao(id, mudar) {
  const atual = lerSessao(id);
  if (!atual) return false;
  const novo = mudar({ ...atual }) ?? atual;
  gravarSessao(id, { ...novo, modo: atual.modo, equipe: atual.equipe ?? null, desde: atual.desde });
  return true;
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
export function emitirPasse(ferramenta, argumentos, idDaChamada, sessao) {
  const agora = Date.now();
  mkdirSync(pastaDosPasses(), { recursive: true, mode: 0o700 });
  limparPassesVencidos(agora);
  const sufixo = createHash("sha256").update(String(idDaChamada ?? agora)).digest("hex").slice(0, 16);
  // O passe leva a sessão que o gerou: é por ela que a ponte sabe a qual equipe a chamada pertence.
  writeFileSync(path.join(pastaDosPasses(), `${resumoDaChamada(ferramenta, argumentos)}.${sufixo}`), idValido(sessao) ? sessao : "", { mode: 0o600 });
}

/**
 * Gasto pela ponte, uma única vez por passe válido: devolve { sessao } (a sessão que gerou o passe,
 * ou "" se desconhecida), ou null. Sem passe, a chamada não sai.
 */
export function gastarPasseDaSessao(ferramenta, argumentos) {
  const agora = Date.now();
  const prefixo = resumoDaChamada(ferramenta, argumentos) + ".";
  for (const nome of listarPasses()) {
    if (!nome.startsWith(prefixo)) continue;
    const arquivo = path.join(pastaDosPasses(), nome);
    try {
      const valido = agora - statSync(arquivo).mtimeMs <= VALIDADE_DO_PASSE_MS;
      const sessao = readFileSync(arquivo, "utf8").trim();
      rmSync(arquivo);
      if (valido) return { sessao: idValido(sessao) ? sessao : "" };
    } catch {
      // outra chamada gastou este passe primeiro; tenta o próximo
    }
  }
  return null;
}

export function gastarPasse(ferramenta, argumentos) {
  return gastarPasseDaSessao(ferramenta, argumentos) !== null;
}

// Pedido de entrada na equipe: nasce quando o membro digita /mural:entrar e libera UMA chamada
// de entrar_na_equipe nesta sessão, por poucos minutos. Sem ele, ninguém troca o token do membro.
export const VALIDADE_DO_PEDIDO_DE_ENTRADA_MS = 5 * 60_000;

// Criar uma equipe também muda os tokens do membro, então segue a mesma regra: só depois do comando.
const PASTA_DO_PEDIDO = { entrada: "entradas", criacao: "criacoes" };

function arquivoDoPedido(tipo, id) {
  return path.join(pastaDeDados(), PASTA_DO_PEDIDO[tipo], id);
}

function pedir(tipo, id) {
  if (!idValido(id)) throw new Error("Identificador de sessão inválido");
  mkdirSync(path.dirname(arquivoDoPedido(tipo, id)), { recursive: true, mode: 0o700 });
  writeFileSync(arquivoDoPedido(tipo, id), "", { mode: 0o600 });
}

function gastarPedido(tipo, id) {
  if (!idValido(id)) return false;
  const arquivo = arquivoDoPedido(tipo, id);
  try {
    const valido = Date.now() - statSync(arquivo).mtimeMs <= VALIDADE_DO_PEDIDO_DE_ENTRADA_MS;
    rmSync(arquivo);
    return valido;
  } catch {
    return false;
  }
}

export const pedirEntrada = (id) => pedir("entrada", id);
export const gastarPedidoDeEntrada = (id) => gastarPedido("entrada", id);
export const pedirCriacao = (id) => pedir("criacao", id);
export const gastarPedidoDeCriacao = (id) => gastarPedido("criacao", id);
