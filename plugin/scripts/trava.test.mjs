// Testes da trava de sessão: a regra é que sessão não ligada pelo membro não gera contato com o servidor.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { beforeEach, test } from "node:test";

const AQUI = path.dirname(fileURLToPath(import.meta.url));
process.env.MURAL_DADOS = mkdtempSync(path.join(tmpdir(), "mural-trava-"));

const { emitirPasse, gastarPasse, ligarSessao, desligarSessao, modoDaSessao, pastaDeDados, pedirEntrada, VALIDADE_DO_PASSE_MS, VALIDADE_DO_PEDIDO_DE_ENTRADA_MS } = await import("./estado.mjs");
const { decidir, PREFIXO_DAS_FERRAMENTAS } = await import("./gancho.mjs");
const { tratar, lerLigacao, entrarNaEquipe, ENTRAR, URL_PADRAO } = await import("./ponte.mjs");

const FERRAMENTAS = JSON.parse(readFileSync(path.join(AQUI, "..", "ferramentas.json"), "utf8"));
const LIGACAO = { token: "mural_teste", url: "http://servidor.invalido" };
const LIGADA = "sessao-ligada-0001";
const FORA = "sessao-desligada-0002";

function evento(sessao, ferramenta, entrada = {}, idDaChamada = "toolu_1") {
  return { session_id: sessao, tool_name: ferramenta, tool_input: entrada, tool_use_id: idDaChamada, hook_event_name: "PreToolUse" };
}

function espiao() {
  const chamadas = [];
  const buscar = async (url, opcoes) => {
    chamadas.push({ url: String(url), opcoes });
    return new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result: { content: [{ type: "text", text: "ok" }] } }), { status: 200 });
  };
  return { chamadas, buscar };
}

function chamada(nome, argumentos = {}) {
  return { jsonrpc: "2.0", id: 7, method: "tools/call", params: { name: nome, arguments: argumentos } };
}

beforeEach(() => {
  desligarSessao(LIGADA);
  desligarSessao(FORA);
  rmSync(path.join(pastaDeDados(), "passes"), { recursive: true, force: true });
  rmSync(path.join(pastaDeDados(), "entradas"), { recursive: true, force: true });
});

test("toda sessão nasce desligada", () => {
  assert.equal(modoDaSessao("sessao-nunca-vista-0003"), null);
  assert.equal(modoDaSessao("../../etc/passwd"), null);
  assert.equal(modoDaSessao(undefined), null);
});

test("sessão desligada: o gancho nega a ferramenta do Mural e não emite passe", async () => {
  const decisao = decidir(evento(FORA, PREFIXO_DAS_FERRAMENTAS + "quem_sou_eu"));
  assert.equal(decisao.hookSpecificOutput.permissionDecision, "deny");
  const { chamadas, buscar } = espiao();
  const resposta = await tratar(chamada("quem_sou_eu"), { ferramentas: FERRAMENTAS, ligacao: LIGACAO, buscar });
  assert.equal(resposta.result.isError, true);
  assert.equal(chamadas.length, 0, "nenhum contato com o servidor");
});

test("sessão ligada: o gancho libera, a ponte chama o servidor uma vez, e o passe não vale duas vezes", async () => {
  ligarSessao(LIGADA, "compartilhada");
  assert.equal(decidir(evento(LIGADA, PREFIXO_DAS_FERRAMENTAS + "quem_sou_eu")), null);
  const { chamadas, buscar } = espiao();
  const contexto = { ferramentas: FERRAMENTAS, ligacao: LIGACAO, buscar };
  const primeira = await tratar(chamada("quem_sou_eu"), contexto);
  assert.equal(primeira.result.content[0].text, "ok");
  assert.equal(chamadas.length, 1);
  assert.equal(chamadas[0].opcoes.headers.authorization, "Bearer mural_teste");
  const segunda = await tratar(chamada("quem_sou_eu"), contexto);
  assert.equal(segunda.result.isError, true);
  assert.equal(chamadas.length, 1, "passe gasto não libera outra chamada");
});

test("ganchos desligados: sem passe a ponte recusa mesmo com a sessão ligada", async () => {
  ligarSessao(LIGADA, "compartilhada");
  const { chamadas, buscar } = espiao();
  const resposta = await tratar(chamada("quem_sou_eu"), { ferramentas: FERRAMENTAS, ligacao: LIGACAO, buscar });
  assert.equal(resposta.result.isError, true);
  assert.equal(chamadas.length, 0);
});

test("o passe vale só para a mesma ferramenta e os mesmos argumentos, e vence em um minuto", () => {
  emitirPasse("quem_sou_eu", { a: 1, b: 2 }, "toolu_a");
  assert.equal(gastarPasse("quem_sou_eu", { a: 1, b: 3 }), false);
  assert.equal(gastarPasse("outra", { a: 1, b: 2 }), false);
  assert.equal(gastarPasse("quem_sou_eu", { b: 2, a: 1 }), true, "ordem das chaves não importa");
  emitirPasse("quem_sou_eu", {}, "toolu_b");
  const pasta = path.join(pastaDeDados(), "passes");
  const velho = new Date(Date.now() - VALIDADE_DO_PASSE_MS - 5_000);
  for (const nome of readdirSync(pasta)) utimesSync(path.join(pasta, nome), velho, velho);
  assert.equal(gastarPasse("quem_sou_eu", {}), false);
});

test("duas chamadas iguais em paralelo recebem um passe cada", () => {
  emitirPasse("quem_sou_eu", {}, "toolu_c");
  emitirPasse("quem_sou_eu", {}, "toolu_d");
  assert.equal(gastarPasse("quem_sou_eu", {}), true);
  assert.equal(gastarPasse("quem_sou_eu", {}), true);
  assert.equal(gastarPasse("quem_sou_eu", {}), false);
});

test("modo só consulta: lê, mas ferramenta de escrita é negada", () => {
  ligarSessao(LIGADA, "consulta");
  assert.equal(decidir(evento(LIGADA, PREFIXO_DAS_FERRAMENTAS + "quem_sou_eu")), null);
  gastarPasse("quem_sou_eu", {});
  const escrita = decidir(evento(LIGADA, PREFIXO_DAS_FERRAMENTAS + "ferramenta_que_nao_e_de_leitura"));
  assert.equal(escrita.hookSpecificOutput.permissionDecision, "deny");
});

test("modo só consulta: consultar e ler passam, publicar é negado; compartilhado libera tudo", () => {
  const leitura = ["quem_sou_eu", "consultar_quadro", "ler_avisos", "ver_equipe"];
  const publicacao = ["publicar_frente", "atualizar_frente", "encerrar_frente", "enviar_aviso", "convidar_membro", "remover_membro"];
  assert.deepEqual(FERRAMENTAS.map((f) => f.name).sort(), [...leitura, ...publicacao].sort(), "ferramenta nova precisa entrar neste teste");
  ligarSessao(LIGADA, "consulta");
  for (const nome of leitura) assert.equal(decidir(evento(LIGADA, PREFIXO_DAS_FERRAMENTAS + nome)), null, nome);
  for (const nome of publicacao) assert.equal(decidir(evento(LIGADA, PREFIXO_DAS_FERRAMENTAS + nome)).hookSpecificOutput.permissionDecision, "deny", nome);
  ligarSessao(LIGADA, "compartilhada");
  for (const nome of [...leitura, ...publicacao]) assert.equal(decidir(evento(LIGADA, PREFIXO_DAS_FERRAMENTAS + nome)), null, nome);
});

test("desligar a sessão fecha o Mural de novo", () => {
  ligarSessao(LIGADA, "compartilhada");
  assert.equal(desligarSessao(LIGADA), true);
  assert.equal(decidir(evento(LIGADA, PREFIXO_DAS_FERRAMENTAS + "quem_sou_eu")).hookSpecificOutput.permissionDecision, "deny");
});

test("o Claude não liga a sessão sozinho: Bash e Write contra a trava são negados, o resto passa", () => {
  const negados = [
    evento(FORA, "Bash", { command: `node /x/plugin/scripts/sessao.mjs compartilhar ${FORA}` }),
    evento(FORA, "Bash", { command: `echo '{"modo":"compartilhada"}' > ${pastaDeDados()}/sessoes/${FORA}.json` }),
    evento(FORA, "Write", { file_path: `${pastaDeDados()}/sessoes/${FORA}.json`, content: "{}" }),
    evento(FORA, "Edit", { file_path: path.join(AQUI, "estado.mjs"), old_string: "a", new_string: "b" }),
    evento(FORA, "Write", { file_path: "/Users/x/.claude/plugins/cache/mural-equipe/mural/0.3.1/scripts/sessao.mjs", content: "x" }),
    evento(FORA, "Bash", { command: "node /outra/copia/scripts/estado.mjs" }),
  ];
  for (const e of negados) assert.equal(decidir(e)?.hookSpecificOutput.permissionDecision, "deny", JSON.stringify(e.tool_input));
  assert.equal(decidir(evento(FORA, "Bash", { command: "npm test" })), null);
  assert.equal(decidir(evento(FORA, "Write", { file_path: "/projeto/src/a.ts", content: "x" })), null);
  // Os fontes do Mural em outra pasta (quem desenvolve o plugin) não são a cópia instalada.
  assert.equal(decidir(evento(FORA, "Edit", { file_path: "/outra/pasta/plugin/scripts/estado.mjs", old_string: "a", new_string: "b" })), null);
  assert.equal(decidir(evento(FORA, "Read", { file_path: "/qualquer" })), null);
});

test("o comando do membro liga, mostra e desliga só a sessão indicada", () => {
  const rodar = (...args) => spawnSync("node", [path.join(AQUI, "sessao.mjs"), ...args], { encoding: "utf8" });
  const dados = pastaDeDados();
  assert.equal(rodar("compartilhar", LIGADA, dados).status, 0);
  assert.equal(modoDaSessao(LIGADA), "compartilhada");
  assert.equal(modoDaSessao(FORA), null);
  assert.match(rodar("estado", LIGADA, dados).stdout, /modo compartilhado/);
  assert.equal(rodar("consultar", LIGADA, dados).status, 0);
  assert.equal(modoDaSessao(LIGADA), "consulta");
  assert.equal(rodar("parar", LIGADA, dados).status, 0);
  assert.equal(modoDaSessao(LIGADA), null);
  const ruim = rodar("compartilhar", "../fuga", dados);
  assert.equal(ruim.status, 0);
  assert.match(ruim.stdout, /nada foi alterado/);
});

test("o gancho como processo: nega pela saída padrão e fica calado quando libera", () => {
  const rodar = (e) => spawnSync("node", [path.join(AQUI, "gancho.mjs")], { input: JSON.stringify(e), encoding: "utf8" });
  const negado = rodar(evento(FORA, PREFIXO_DAS_FERRAMENTAS + "quem_sou_eu"));
  assert.equal(negado.status, 0);
  assert.equal(JSON.parse(negado.stdout).hookSpecificOutput.permissionDecision, "deny");
  ligarSessao(LIGADA, "compartilhada");
  const liberado = rodar(evento(LIGADA, PREFIXO_DAS_FERRAMENTAS + "quem_sou_eu"));
  assert.equal(liberado.stdout, "");
  assert.equal(gastarPasse("quem_sou_eu", {}), true);
  assert.equal(rodar("isto não é json").stdout, "");
});

test("abrir a sessão não fala com o servidor: initialize e tools/list são locais", async () => {
  const { chamadas, buscar } = espiao();
  const contexto = { ferramentas: FERRAMENTAS, ligacao: LIGACAO, buscar };
  const inicio = await tratar({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18" } }, contexto);
  assert.equal(inicio.result.serverInfo.name, "mural");
  const lista = await tratar({ jsonrpc: "2.0", id: 2, method: "tools/list" }, contexto);
  assert.deepEqual(lista.result.tools.map((f) => f.name), [...FERRAMENTAS.map((f) => f.name), ENTRAR]);
  assert.equal(await tratar({ jsonrpc: "2.0", method: "notifications/initialized" }, contexto), null);
  assert.equal(chamadas.length, 0);
});

test("só a ponte tem código de rede; trava, gancho e comando não têm", () => {
  const rede = /\bfetch\b|node:https?|node:net|node:dgram|node:tls|XMLHttpRequest|WebSocket/;
  for (const arquivo of ["estado.mjs", "gancho.mjs", "sessao.mjs"]) {
    assert.ok(!rede.test(readFileSync(path.join(AQUI, arquivo), "utf8")), `${arquivo} não pode falar com a rede`);
  }
});

test("a ponte só aceita token e endereço com a forma certa", () => {
  const semArquivo = { MURAL_TOKEN_ARQUIVO: path.join(pastaDeDados(), "nao-existe") };
  assert.deepEqual(lerLigacao({ MURAL_TOKEN: "${user_config.token}", MURAL_URL: "", ...semArquivo }), { token: undefined, url: URL_PADRAO });
  const arquivo = path.join(pastaDeDados(), "token-de-teste");
  writeFileSync(arquivo, "mural_do_arquivo\n");
  assert.equal(lerLigacao({ MURAL_TOKEN: "", MURAL_TOKEN_ARQUIVO: arquivo }).token, "mural_do_arquivo");
  assert.equal(lerLigacao({ MURAL_TOKEN: "mural_da_configuracao", MURAL_TOKEN_ARQUIVO: arquivo }).token, "mural_da_configuracao");
  assert.deepEqual(lerLigacao({ MURAL_TOKEN: " mural_abc ", MURAL_URL: "https://x.dev" }), { token: "mural_abc", url: "https://x.dev" });
});

// ---------- Entrar na equipe com convite ----------

const CODIGO = "convite_" + "a".repeat(24);

function servidorDeConvite(resposta, status = 200) {
  const chamadas = [];
  const buscar = async (url, opcoes) => {
    chamadas.push({ url: String(url), corpo: JSON.parse(opcoes.body) });
    return new Response(JSON.stringify(resposta), { status });
  };
  return { chamadas, buscar };
}

test("entrar na equipe: sem o comando do membro o gancho nega, em qualquer sessão", () => {
  const ferramenta = PREFIXO_DAS_FERRAMENTAS + ENTRAR;
  assert.equal(decidir(evento(FORA, ferramenta, { codigo: CODIGO })).hookSpecificOutput.permissionDecision, "deny");
  ligarSessao(LIGADA, "compartilhada");
  assert.equal(decidir(evento(LIGADA, ferramenta, { codigo: CODIGO })).hookSpecificOutput.permissionDecision, "deny", "sessão compartilhada não basta");
});

test("entrar na equipe: o comando do membro libera uma chamada, só naquela sessão e por poucos minutos", () => {
  const ferramenta = PREFIXO_DAS_FERRAMENTAS + ENTRAR;
  pedirEntrada(FORA);
  assert.equal(decidir(evento(LIGADA, ferramenta, { codigo: CODIGO })).hookSpecificOutput.permissionDecision, "deny", "pedido de outra sessão não serve");
  assert.equal(decidir(evento(FORA, ferramenta, { codigo: CODIGO })), null);
  assert.equal(gastarPasse(ENTRAR, { codigo: CODIGO }), true);
  assert.equal(decidir(evento(FORA, ferramenta, { codigo: CODIGO })).hookSpecificOutput.permissionDecision, "deny", "o pedido vale uma vez");
  pedirEntrada(FORA);
  const velho = new Date(Date.now() - VALIDADE_DO_PEDIDO_DE_ENTRADA_MS - 5_000);
  utimesSync(path.join(pastaDeDados(), "entradas", FORA), velho, velho);
  assert.equal(decidir(evento(FORA, ferramenta, { codigo: CODIGO })).hookSpecificOutput.permissionDecision, "deny", "pedido velho não vale");
});

test("entrar na equipe: a ponte grava o token e não o devolve na resposta", async () => {
  const { chamadas, buscar } = servidorDeConvite({ token: "mural_token_secreto_do_novato", membro: "Novato", equipe: "Piloto" });
  const gravados = [];
  pedirEntrada(FORA);
  decidir(evento(FORA, PREFIXO_DAS_FERRAMENTAS + ENTRAR, { codigo: CODIGO }));
  const resposta = await tratar(chamada(ENTRAR, { codigo: CODIGO }), { ferramentas: FERRAMENTAS, ligacao: { token: undefined, url: "http://servidor.invalido" }, buscar, gravar: (t) => gravados.push(t) });
  assert.deepEqual(gravados, ["mural_token_secreto_do_novato"]);
  assert.deepEqual(chamadas, [{ url: "http://servidor.invalido/convites/aceitar", corpo: { codigo: CODIGO } }]);
  assert.ok(!JSON.stringify(resposta).includes("mural_token_secreto"), "o token não entra na conversa");
  assert.match(resposta.result.content[0].text, /Novato agora é membro da equipe Piloto/);
});

test("entrar na equipe: código fora da forma não sai do computador; recusa do servidor não grava nada", async () => {
  const semRede = servidorDeConvite({});
  const gravados = [];
  const ruim = await entrarNaEquipe('x"; rm -rf ~ #', "http://servidor.invalido", semRede.buscar, (t) => gravados.push(t));
  assert.equal(ruim.isError, true);
  assert.equal(semRede.chamadas.length, 0);
  const recusa = servidorDeConvite({ erro: "Convite inválido, já usado ou vencido." }, 400);
  const recusado = await entrarNaEquipe(CODIGO, "http://servidor.invalido", recusa.buscar, (t) => gravados.push(t));
  assert.equal(recusado.isError, true);
  assert.match(recusado.content[0].text, /já usado/);
  assert.deepEqual(gravados, []);
});

test("entrar na equipe: sem passe a ponte não chama o servidor", async () => {
  const { chamadas, buscar } = servidorDeConvite({ token: "mural_x", membro: "N", equipe: "P" });
  const resposta = await tratar(chamada(ENTRAR, { codigo: CODIGO }), { ferramentas: FERRAMENTAS, ligacao: LIGACAO, buscar, gravar: () => assert.fail("não devia gravar") });
  assert.equal(resposta.result.isError, true);
  assert.equal(chamadas.length, 0);
});

test("o Claude não mexe no arquivo do token por conta própria", () => {
  assert.equal(decidir(evento(FORA, "Bash", { command: "cat ~/.config/mural-equipe/token" }))?.hookSpecificOutput.permissionDecision, "deny");
  assert.equal(decidir(evento(FORA, "Write", { file_path: "/Users/x/.config/mural-equipe/token", content: "mural_falso" }))?.hookSpecificOutput.permissionDecision, "deny");
});
