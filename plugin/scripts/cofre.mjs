// Os tokens do membro neste computador: um por equipe. Só arquivo local; este módulo não fala com a rede.
//
// equipes.json -> { padrao: "Nome", equipes: { "Nome": "mural_..." } }
// token        -> formato antigo, de quando só havia uma equipe: um token sem nome. Continua valendo
//                 como equipe padrão até a ponte descobrir o nome dela e passá-lo para o equipes.json.
import { chmodSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";

const PREFIXO = "mural_";

function pasta(ambiente) {
  return ambiente.MURAL_COFRE || path.join(homedir(), ".config", "mural-equipe");
}

/** A pasta de configuração do Mural neste computador (tokens e lista de termos proibidos). */
export function pastaDoCofre(ambiente = process.env) {
  return pasta(ambiente);
}

export function arquivoDoToken(ambiente = process.env) {
  return ambiente.MURAL_TOKEN_ARQUIVO || path.join(pasta(ambiente), "token");
}

function arquivoDasEquipes(ambiente) {
  return path.join(pasta(ambiente), "equipes.json");
}

function tokenValido(valor) {
  return typeof valor === "string" && valor.trim().startsWith(PREFIXO) ? valor.trim() : undefined;
}

function tokenAntigo(ambiente) {
  // O token informado na configuração do plugin tem a mesma natureza: um token só, sem nome de equipe.
  const daConfiguracao = tokenValido(ambiente.MURAL_TOKEN) ?? tokenValido(ambiente.MURAL_TOKEN_LOCAL);
  if (daConfiguracao) return daConfiguracao;
  try {
    return tokenValido(readFileSync(arquivoDoToken(ambiente), "utf8"));
  } catch {
    return undefined;
  }
}

/** { padrao, equipes, antigo }: `antigo` é o token sem nome, quando ainda existe. */
export function lerCofre(ambiente = process.env) {
  let dados = {};
  try {
    dados = JSON.parse(readFileSync(arquivoDasEquipes(ambiente), "utf8"));
  } catch {
    // ainda não há equipes.json
  }
  const equipes = {};
  for (const [nome, token] of Object.entries(dados.equipes ?? {})) {
    if (tokenValido(token) && nome.trim()) equipes[nome.trim()] = token.trim();
  }
  const padrao = typeof dados.padrao === "string" && equipes[dados.padrao] ? dados.padrao : (Object.keys(equipes)[0] ?? null);
  const antigo = tokenAntigo(ambiente);
  // Token antigo que já está guardado com nome não conta duas vezes.
  return { padrao, equipes, antigo: antigo && !Object.values(equipes).includes(antigo) ? antigo : undefined };
}

function gravarCofre(cofre, ambiente) {
  mkdirSync(pasta(ambiente), { recursive: true, mode: 0o700 });
  const arquivo = arquivoDasEquipes(ambiente);
  writeFileSync(arquivo, JSON.stringify({ padrao: cofre.padrao, equipes: cofre.equipes }, null, 2) + "\n", { mode: 0o600 });
  chmodSync(arquivo, 0o600);
}

/** Nome da equipe como está guardado, aceitando diferença de maiúsculas; null se o membro não está nela aqui. */
export function nomeGuardado(nome, ambiente = process.env) {
  const procurado = String(nome ?? "").trim().toLowerCase();
  if (!procurado) return null;
  return Object.keys(lerCofre(ambiente).equipes).find((n) => n.toLowerCase() === procurado) ?? null;
}

/** As equipes do membro neste computador. O token antigo aparece como equipe sem nome (null). */
export function equipesDoMembro(ambiente = process.env) {
  const cofre = lerCofre(ambiente);
  const nomes = Object.keys(cofre.equipes);
  return cofre.antigo ? [null, ...nomes] : nomes;
}

/**
 * O token a usar numa chamada. `equipe` é o nome anotado na sessão; null quer dizer a equipe padrão:
 * o token antigo, se existir, senão a padrão do equipes.json. `antigo` diz se o token ainda está sem nome.
 */
export function tokenDaEquipe(equipe, ambiente = process.env) {
  const cofre = lerCofre(ambiente);
  if (equipe) {
    const nome = nomeGuardado(equipe, ambiente);
    return nome ? { token: cofre.equipes[nome], equipe: nome, antigo: false } : { token: undefined, equipe: null, antigo: false };
  }
  if (cofre.antigo) return { token: cofre.antigo, equipe: null, antigo: true };
  if (cofre.padrao) return { token: cofre.equipes[cofre.padrao], equipe: cofre.padrao, antigo: false };
  return { token: undefined, equipe: null, antigo: false };
}

/** Guarda (ou troca) o token de uma equipe. A primeira equipe guardada vira a padrão. */
export function guardarToken(equipe, token, ambiente = process.env) {
  const nome = String(equipe ?? "").trim();
  if (!nome || !tokenValido(token)) throw new Error("Equipe ou token inválido");
  const cofre = lerCofre(ambiente);
  const existente = Object.keys(cofre.equipes).find((n) => n.toLowerCase() === nome.toLowerCase());
  if (existente && existente !== nome) delete cofre.equipes[existente];
  cofre.equipes[nome] = token.trim();
  if (!cofre.padrao || cofre.padrao === existente) cofre.padrao = nome;
  gravarCofre(cofre, ambiente);
}

/**
 * A ponte descobriu o nome da equipe do token antigo: passa-o para o equipes.json, como padrão,
 * e apaga o arquivo antigo. Não mexe em token vindo da configuração do plugin.
 */
export function darNomeAoTokenAntigo(equipe, ambiente = process.env) {
  const cofre = lerCofre(ambiente);
  const nome = String(equipe ?? "").trim();
  if (!cofre.antigo || !nome) return false;
  cofre.equipes[nome] = cofre.antigo;
  cofre.padrao = nome;
  gravarCofre(cofre, ambiente);
  try {
    if (tokenValido(readFileSync(arquivoDoToken(ambiente), "utf8")) === cofre.antigo) rmSync(arquivoDoToken(ambiente), { force: true });
  } catch {
    // o token antigo veio da configuração do plugin, não do arquivo
  }
  return true;
}
