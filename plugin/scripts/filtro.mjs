// Filtro local do que sai para a equipe. Roda antes de a chamada existir: o que ele barra
// não chega à ponte nem ao servidor. Não fala com a rede.
//
// A regra "publique só resumos" é uma instrução ao Claude; isto é a rede de segurança para o
// que tem forma reconhecível: segredos, documentos pessoais e os termos que o membro proibiu.
import { readFileSync } from "node:fs";
import path from "node:path";
import { pastaDoCofre } from "./cofre.mjs";

const PADROES = [
  ["um token do Mural", /\b(?:mural|convite)_[A-Za-z0-9_-]{20,}/],
  ["uma chave privada", /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ["uma chave de API", /\b(?:sk|pk|rk)[-_][A-Za-z0-9_-]{20,}|\bgh[pousr]_[A-Za-z0-9]{30,}|\bgithub_pat_[A-Za-z0-9_]{30,}|\bAKIA[0-9A-Z]{16}\b|\bxox[abprs]-[A-Za-z0-9-]{10,}|\bAIza[0-9A-Za-z_-]{30,}/],
  ["um token de acesso (JWT)", /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{5,}/],
  ["um endereço com usuário e senha", /\b[a-z][a-z0-9+.-]*:\/\/[^\s/:@]+:[^\s/@]+@/i],
  ["uma senha", /\b(?:senha|password|passwd|pwd|secret|segredo|api[_-]?key|token)\b\s*[:=]\s*["']?(?=[^\s"']*\d)(?=[^\s"']*[A-Za-z])[^\s"']{8,}/i],
  ["um CPF", /\b\d{3}\.\d{3}\.\d{3}-\d{2}\b/],
  ["um CNPJ", /\b\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}\b/],
  ["um número de cartão", /\b(?:\d{4}[ -]){3}\d{4}\b/],
];

export const ARQUIVO_DE_TERMOS = "termos-proibidos.txt";

/** Termos que o membro não quer ver publicados: um por linha; linha em branco ou começada por # não conta. */
export function termosProibidos(ambiente = process.env) {
  try {
    return readFileSync(path.join(pastaDoCofre(ambiente), ARQUIVO_DE_TERMOS), "utf8")
      .split("\n")
      .map((linha) => linha.trim())
      .filter((linha) => linha.length >= 3 && !linha.startsWith("#"));
  } catch {
    return [];
  }
}

function textos(valor, saida = []) {
  if (typeof valor === "string") saida.push(valor);
  else if (Array.isArray(valor)) valor.forEach((v) => textos(v, saida));
  else if (valor && typeof valor === "object") Object.values(valor).forEach((v) => textos(v, saida));
  return saida;
}

/**
 * Examina o que uma ferramenta que publica vai enviar. Devolve o motivo da recusa, sem repetir
 * o trecho barrado (um segredo não deve ir parar na conversa), ou null se nada foi encontrado.
 */
export function motivoParaBarrar(argumentos, ambiente = process.env) {
  const tudo = textos(argumentos).join("\n");
  if (!tudo) return null;
  for (const [oQue, padrao] of PADROES) {
    if (padrao.test(tudo)) return `o texto parece conter ${oQue}`;
  }
  const minusculo = tudo.toLowerCase();
  if (termosProibidos(ambiente).some((termo) => minusculo.includes(termo.toLowerCase()))) {
    return "o texto contém um termo que o membro proibiu de publicar";
  }
  return null;
}
