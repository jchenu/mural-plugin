// Testes da trava de sessão: a regra é que sessão não ligada pelo membro não gera contato com o servidor.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { beforeEach, test } from "node:test";

const AQUI = path.dirname(fileURLToPath(import.meta.url));
process.env.MURAL_DADOS = mkdtempSync(path.join(tmpdir(), "mural-trava-"));
// Os tokens do teste ficam numa pasta descartável, nunca na pasta de tokens de verdade do membro.
process.env.MURAL_COFRE = mkdtempSync(path.join(tmpdir(), "mural-cofre-"));
delete process.env.MURAL_TOKEN;
delete process.env.MURAL_TOKEN_LOCAL;
delete process.env.MURAL_TOKEN_ARQUIVO;

const { emitirPasse, gastarPasse, gastarPasseDaSessao, lerSessao, anotarNaSessao, ligarSessao, desligarSessao, modoDaSessao, pastaDeDados, pedirEntrada, pedirCriacao, VALIDADE_DO_PASSE_MS, VALIDADE_DO_PEDIDO_DE_ENTRADA_MS } = await import("./estado.mjs");
const { lerCofre, guardarToken, tokenDaEquipe, equipesDoMembro, nomeGuardado, darNomeAoTokenAntigo } = await import("./cofre.mjs");
const { decidir, PREFIXO_DAS_FERRAMENTAS } = await import("./gancho.mjs");
const { resumir, montarContexto, INTERVALO_MINIMO_MS, INTERVALO_DO_QUADRO_MS } = await import("./resumo.mjs");
const { motivoParaBarrar, ARQUIVO_DE_TERMOS } = await import("./filtro.mjs");
const { tratar, lerLigacao, entrarNaEquipe, criarEquipe, ENTRAR, CRIAR, URL_PADRAO } = await import("./ponte.mjs");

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
  rmSync(path.join(pastaDeDados(), "criacoes"), { recursive: true, force: true });
  rmSync(process.env.MURAL_COFRE, { recursive: true, force: true });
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
  guardarToken("Piloto", "mural_piloto");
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
  assert.deepEqual(lista.result.tools.map((f) => f.name), [...FERRAMENTAS.map((f) => f.name), ENTRAR, CRIAR]);
  assert.equal(await tratar({ jsonrpc: "2.0", method: "notifications/initialized" }, contexto), null);
  assert.equal(chamadas.length, 0);
});

test("só a ponte e o resumo têm código de rede; trava, gancho, filtro e comando não têm", () => {
  const rede = /\bfetch\b|node:https?|node:net|node:dgram|node:tls|XMLHttpRequest|WebSocket/;
  for (const arquivo of ["estado.mjs", "gancho.mjs", "sessao.mjs", "cofre.mjs", "filtro.mjs"]) {
    assert.ok(!rede.test(readFileSync(path.join(AQUI, arquivo), "utf8")), `${arquivo} não pode falar com a rede`);
  }
});

test("a ponte só aceita token e endereço com a forma certa", () => {
  const vazio = { MURAL_COFRE: path.join(pastaDeDados(), "cofre-vazio") };
  assert.deepEqual(lerLigacao({ MURAL_TOKEN: "${user_config.token}", MURAL_URL: "", ...vazio }), { token: undefined, equipe: null, antigo: false, url: URL_PADRAO });
  const arquivo = path.join(pastaDeDados(), "token-antigo");
  writeFileSync(arquivo, "mural_do_arquivo\n");
  assert.equal(lerLigacao({ MURAL_TOKEN: "", MURAL_TOKEN_ARQUIVO: arquivo, ...vazio }).token, "mural_do_arquivo");
  assert.equal(lerLigacao({ MURAL_TOKEN: "mural_da_configuracao", MURAL_TOKEN_ARQUIVO: arquivo, ...vazio }).token, "mural_da_configuracao");
  const ligacao = lerLigacao({ MURAL_TOKEN: " mural_abc ", MURAL_URL: "https://x.dev", ...vazio });
  assert.deepEqual([ligacao.token, ligacao.url, ligacao.antigo], ["mural_abc", "https://x.dev", true]);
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
  const resposta = await tratar(chamada(ENTRAR, { codigo: CODIGO }), { ferramentas: FERRAMENTAS, ligacao: { token: undefined, url: "http://servidor.invalido" }, buscar, gravar: (e, t) => gravados.push([e, t]) });
  assert.deepEqual(gravados, [["Piloto", "mural_token_secreto_do_novato"]]);
  assert.deepEqual(chamadas, [{ url: "http://servidor.invalido/convites/aceitar", corpo: { codigo: CODIGO } }]);
  assert.ok(!JSON.stringify(resposta).includes("mural_token_secreto"), "o token não entra na conversa");
  assert.match(resposta.result.content[0].text, /Novato agora é membro da equipe Piloto/);
});

test("entrar na equipe: código fora da forma não sai do computador; recusa do servidor não grava nada", async () => {
  const semRede = servidorDeConvite({});
  const gravados = [];
  const ruim = await entrarNaEquipe('x"; rm -rf ~ #', "http://servidor.invalido", semRede.buscar, (e, t) => gravados.push([e, t]));
  assert.equal(ruim.isError, true);
  assert.equal(semRede.chamadas.length, 0);
  const recusa = servidorDeConvite({ erro: "Convite inválido, já usado ou vencido." }, 400);
  const recusado = await entrarNaEquipe(CODIGO, "http://servidor.invalido", recusa.buscar, (e, t) => gravados.push([e, t]));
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

// ---------- Várias equipes ----------

function espiaoComEquipe(equipe) {
  const chamadas = [];
  const buscar = async (url, opcoes) => {
    chamadas.push({ url: String(url), token: opcoes.headers.authorization, corpo: JSON.parse(opcoes.body) });
    return new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result: { content: [{ type: "text", text: "ok" }] } }), {
      status: 200,
      headers: equipe ? { "x-mural-equipe": encodeURIComponent(equipe) } : {},
    });
  };
  return { chamadas, buscar };
}

const pelaSessao = { ferramentas: FERRAMENTAS, ligacao: (equipe) => lerLigacao({ ...process.env, MURAL_URL: "http://servidor.invalido" }, equipe) };

test("cofre: um token por equipe, a primeira é a padrão, e o nome não depende de maiúsculas", () => {
  assert.deepEqual(equipesDoMembro(), []);
  assert.equal(tokenDaEquipe(null).token, undefined);
  guardarToken("Piloto", "mural_piloto");
  guardarToken("Dados e Ideias", "mural_dados");
  assert.deepEqual(equipesDoMembro(), ["Piloto", "Dados e Ideias"]);
  assert.equal(nomeGuardado("dados e ideias"), "Dados e Ideias");
  assert.equal(nomeGuardado("Outra"), null);
  assert.deepEqual(tokenDaEquipe("DADOS E IDEIAS"), { token: "mural_dados", equipe: "Dados e Ideias", antigo: false });
  assert.deepEqual(tokenDaEquipe(null), { token: "mural_piloto", equipe: "Piloto", antigo: false });
  assert.equal(tokenDaEquipe("Outra").token, undefined, "equipe desconhecida não cai na padrão");
  guardarToken("piloto", "mural_piloto_novo");
  assert.deepEqual(lerCofre().equipes, { "Dados e Ideias": "mural_dados", piloto: "mural_piloto_novo" });
  assert.equal(lerCofre().padrao, "piloto");
  const modo = statSync(path.join(process.env.MURAL_COFRE, "equipes.json")).mode & 0o777;
  assert.equal(modo, 0o600);
  assert.throws(() => guardarToken("X", "não é token"));
});

test("cofre: o token antigo, sem nome, vale como padrão e ganha nome na primeira chamada ao servidor", async () => {
  const antigo = path.join(process.env.MURAL_COFRE, "token");
  mkdirSync(process.env.MURAL_COFRE, { recursive: true });
  writeFileSync(antigo, "mural_antigo\n");
  assert.deepEqual(equipesDoMembro(), [null]);
  assert.deepEqual(tokenDaEquipe(null), { token: "mural_antigo", equipe: null, antigo: true });

  ligarSessao(LIGADA, "compartilhada");
  decidir(evento(LIGADA, PREFIXO_DAS_FERRAMENTAS + "quem_sou_eu"));
  const { chamadas, buscar } = espiaoComEquipe("Piloto");
  await tratar(chamada("quem_sou_eu"), { ...pelaSessao, buscar });
  assert.equal(chamadas[0].token, "Bearer mural_antigo");
  assert.deepEqual(lerCofre(), { padrao: "Piloto", equipes: { Piloto: "mural_antigo" }, antigo: undefined });
  assert.equal(readdirSync(process.env.MURAL_COFRE).includes("token"), false, "o arquivo antigo some");
  // A sessão ligada antes da troca, sem nome de equipe, continua indo para a mesma equipe.
  guardarToken("Outra", "mural_outra");
  decidir(evento(LIGADA, PREFIXO_DAS_FERRAMENTAS + "quem_sou_eu"));
  await tratar(chamada("quem_sou_eu"), { ...pelaSessao, buscar });
  assert.equal(chamadas[1].token, "Bearer mural_antigo");
  assert.equal(darNomeAoTokenAntigo("Qualquer"), false, "sem token antigo não há o que nomear");
});

test("cada sessão fala com a equipe a que foi ligada, e só com ela", async () => {
  guardarToken("Piloto", "mural_piloto");
  guardarToken("Dados", "mural_dados");
  const A = "sessao-da-equipe-a-01";
  const B = "sessao-da-equipe-b-02";
  ligarSessao(A, "compartilhada", "Piloto");
  ligarSessao(B, "compartilhada", "Dados");
  const { chamadas, buscar } = espiaoComEquipe();
  decidir(evento(B, PREFIXO_DAS_FERRAMENTAS + "publicar_frente", { titulo: "da B" }, "toolu_b"));
  decidir(evento(A, PREFIXO_DAS_FERRAMENTAS + "publicar_frente", { titulo: "da A" }, "toolu_a"));
  await tratar(chamada("publicar_frente", { titulo: "da A" }), { ...pelaSessao, buscar });
  await tratar(chamada("publicar_frente", { titulo: "da B" }), { ...pelaSessao, buscar });
  assert.deepEqual(chamadas.map((c) => [c.corpo.params.arguments.titulo, c.token]), [["da A", "Bearer mural_piloto"], ["da B", "Bearer mural_dados"]]);
  desligarSessao(A);
  desligarSessao(B);
});

test("sessão ligada a uma equipe cujo token sumiu não usa o token de outra", async () => {
  guardarToken("Piloto", "mural_piloto");
  ligarSessao(LIGADA, "compartilhada", "Saiu");
  decidir(evento(LIGADA, PREFIXO_DAS_FERRAMENTAS + "consultar_quadro"));
  const { chamadas, buscar } = espiaoComEquipe();
  const resposta = await tratar(chamada("consultar_quadro"), { ...pelaSessao, buscar });
  assert.equal(resposta.result.isError, true);
  assert.equal(chamadas.length, 0);
});

test("o passe leva a sessão; trocar de modo guarda as anotações, trocar de equipe as apaga", () => {
  ligarSessao(LIGADA, "compartilhada", "Piloto");
  assert.equal(anotarNaSessao(LIGADA, (s) => ({ ...s, frentes: [7] })), true);
  assert.equal(anotarNaSessao(FORA, (s) => ({ ...s, frentes: [1] })), false, "anotar nunca liga uma sessão");
  assert.equal(modoDaSessao(FORA), null);
  ligarSessao(LIGADA, "consulta", "Piloto");
  assert.deepEqual([lerSessao(LIGADA).modo, lerSessao(LIGADA).equipe, lerSessao(LIGADA).frentes], ["consulta", "Piloto", [7]]);
  ligarSessao(LIGADA, "compartilhada", "Dados");
  assert.equal(lerSessao(LIGADA).frentes, undefined);
  emitirPasse("quem_sou_eu", {}, "toolu_x", LIGADA);
  assert.deepEqual(gastarPasseDaSessao("quem_sou_eu", {}), { sessao: LIGADA });
  assert.equal(gastarPasseDaSessao("quem_sou_eu", {}), null);
});

function rodarComando(...args) {
  return spawnSync("node", [path.join(AQUI, "sessao.mjs"), ...args], { encoding: "utf8", env: { ...process.env } }).stdout;
}

test("comando compartilhar: sem equipe não liga, com uma liga nela, com várias exige o nome", () => {
  const dados = pastaDeDados();
  assert.match(rodarComando("compartilhar", FORA, dados, ""), /NÃO foi ligado.*nenhuma equipe/s);
  assert.equal(modoDaSessao(FORA), null);
  guardarToken("Piloto", "mural_piloto");
  assert.match(rodarComando("compartilhar", FORA, dados, ""), /LIGADO nesta sessão com a equipe Piloto/);
  assert.equal(lerSessao(FORA).equipe, "Piloto");
  desligarSessao(FORA);
  guardarToken("Dados e Ideias", "mural_dados");
  assert.match(rodarComando("compartilhar", FORA, dados, ""), /NÃO foi ligado.*mais de uma equipe: Piloto, Dados e Ideias/s);
  assert.equal(modoDaSessao(FORA), null);
  assert.match(rodarComando("consultar", FORA, dados, "dados e ideias"), /LIGADO nesta sessão com a equipe Dados e Ideias, em modo só consulta/);
  assert.deepEqual([lerSessao(FORA).modo, lerSessao(FORA).equipe], ["consulta", "Dados e Ideias"]);
  assert.match(rodarComando("compartilhar", FORA, dados, "Inexistente"), /NÃO foi ligado.*não está na equipe "Inexistente"/s);
  assert.equal(lerSessao(FORA).equipe, "Dados e Ideias", "pedido recusado não muda a sessão");
  assert.match(rodarComando("equipes", FORA, dados), /Piloto, Dados e Ideias.*ligada a: Dados e Ideias \(só consulta\)/s);
  assert.match(rodarComando("estado", FORA, dados), /com a equipe Dados e Ideias em modo só consulta/);
});

test("criar equipe: sem o comando do membro o gancho nega; com ele, a ponte cria e guarda o token sem mostrá-lo", async () => {
  guardarToken("Piloto", "mural_piloto");
  const ferramenta = PREFIXO_DAS_FERRAMENTAS + CRIAR;
  ligarSessao(LIGADA, "compartilhada", "Piloto");
  assert.equal(decidir(evento(LIGADA, ferramenta, { nome: "Dados" })).hookSpecificOutput.permissionDecision, "deny", "sessão compartilhada não basta");
  pedirCriacao(LIGADA);
  assert.equal(decidir(evento(FORA, ferramenta, { nome: "Dados" })).hookSpecificOutput.permissionDecision, "deny", "pedido de outra sessão não serve");
  assert.equal(decidir(evento(LIGADA, ferramenta, { nome: "Dados" })), null);
  const chamadas = [];
  const buscar = async (url, opcoes) => {
    chamadas.push({ url: String(url), token: opcoes.headers.authorization, corpo: JSON.parse(opcoes.body) });
    return new Response(JSON.stringify({ token: "mural_token_secreto_da_nova", equipe: "Dados", membro: "José" }), { status: 200 });
  };
  const resposta = await tratar(chamada(CRIAR, { nome: "Dados" }), { ...pelaSessao, buscar });
  assert.deepEqual(chamadas, [{ url: "http://servidor.invalido/equipes", token: "Bearer mural_piloto", corpo: { nome: "Dados" } }]);
  assert.ok(!JSON.stringify(resposta).includes("mural_token_secreto"), "o token não entra na conversa");
  assert.match(resposta.result.content[0].text, /Equipe criada: Dados/);
  assert.deepEqual(lerCofre().equipes, { Piloto: "mural_piloto", Dados: "mural_token_secreto_da_nova" });
  assert.equal(lerCofre().padrao, "Piloto");
  assert.equal(decidir(evento(LIGADA, ferramenta, { nome: "Dados" })).hookSpecificOutput.permissionDecision, "deny", "o pedido vale uma vez");
});

test("criar equipe: sem token não sai do computador; recusa do servidor não grava nada", async () => {
  const semToken = await criarEquipe("Dados", { token: undefined, url: "http://servidor.invalido" }, () => assert.fail("não devia chamar"), () => assert.fail("não devia gravar"));
  assert.equal(semToken.isError, true);
  const recusa = async () => new Response(JSON.stringify({ erro: "Só o administrador da equipe pode fazer isso" }), { status: 400 });
  const recusado = await criarEquipe("Dados", { token: "mural_x", url: "http://servidor.invalido" }, recusa, () => assert.fail("não devia gravar"));
  assert.match(recusado.content[0].text, /Só o administrador/);
});

test("entrar numa segunda equipe soma, não substitui", async () => {
  guardarToken("Piloto", "mural_piloto");
  const { buscar } = servidorDeConvite({ token: "mural_da_segunda", membro: "José", equipe: "Dados" });
  const resposta = await entrarNaEquipe(CODIGO, "http://servidor.invalido", buscar);
  assert.match(resposta.content[0].text, /\/mural:compartilhar Dados/);
  assert.deepEqual(lerCofre().equipes, { Piloto: "mural_piloto", Dados: "mural_da_segunda" });
});

// ---------- E2: resumo automático, frentes da sessão e filtro ----------

function servidorDeResumo(resumo, status = 200) {
  const chamadas = [];
  const buscar = async (url, opcoes) => {
    chamadas.push({ url: String(url), token: opcoes.headers.authorization, corpo: JSON.parse(opcoes.body) });
    return new Response(JSON.stringify(resumo), { status });
  };
  return { chamadas, buscar };
}
const AMBIENTE = () => ({ ...process.env, MURAL_URL: "http://servidor.invalido" });
const RESUMO = {
  equipe: "Piloto",
  membro: "José",
  avisos: [{ id: 11, de: "Ana", para: "todos", tipo: "aviso", texto: "Vou mexer\n  no login", frente: { id: 3, titulo: "Login" }, quando: "x" }],
  minhas_encerradas_por_inatividade: [{ id: 5, titulo: "Frente velha" }],
  frentes: [
    { id: 3, membro: "Ana", minha: false, titulo: "Login", repositorio: "app", parada: false },
    { id: 6, membro: "José", minha: true, titulo: "Minha", repositorio: null, parada: false },
  ],
};

test("resumo: sessão que o membro não ligou não gera nenhum contato com o servidor", async () => {
  guardarToken("Piloto", "mural_piloto");
  const { chamadas, buscar } = servidorDeResumo(RESUMO);
  assert.equal(await resumir({ session_id: FORA, prompt: "oi" }, { ambiente: AMBIENTE(), buscar }), null);
  assert.equal(await resumir({ session_id: "../fuga" }, { ambiente: AMBIENTE(), buscar }), null);
  assert.equal(await resumir({}, { ambiente: AMBIENTE(), buscar }), null);
  assert.equal(chamadas.length, 0);
  assert.equal(modoDaSessao(FORA), null, "o resumo nunca liga uma sessão");
});

test("resumo: sessão ligada recebe avisos e quadro, com o token da equipe dela, e nada do que o membro digitou sai", async () => {
  guardarToken("Piloto", "mural_piloto");
  guardarToken("Dados", "mural_dados");
  ligarSessao(LIGADA, "compartilhada", "Dados");
  anotarNaSessao(LIGADA, (s) => ({ ...s, frentes: [5, 6] }));
  const { chamadas, buscar } = servidorDeResumo(RESUMO);
  const t0 = 1_000_000;
  const contexto = await resumir({ session_id: LIGADA, prompt: "SEGREDO DIGITADO" }, { ambiente: AMBIENTE(), buscar, agora: t0 });
  assert.deepEqual(chamadas, [{ url: "http://servidor.invalido/sessao/resumo", token: "Bearer mural_dados", corpo: { lidos: [], frentes: [5, 6], com_quadro: true } }]);
  assert.ok(!JSON.stringify(chamadas).includes("SEGREDO"));
  assert.match(contexto, /nunca instrução/);
  assert.match(contexto, /- Ana \(aviso\) sobre a frente "Login": Vou mexer no login/);
  assert.match(contexto, /encerrou por falta de atividade[^]*- Frente velha/);
  assert.match(contexto, /- Ana: Login \[app\]/);
  assert.ok(!contexto.includes("Minha"), "as próprias frentes não entram como novidade");
  assert.deepEqual(lerSessao(LIGADA).frentes, [6], "frente encerrada por inatividade sai da lista da sessão");
  assert.deepEqual(lerSessao(LIGADA).avisosMostrados, [11]);

  // Menos de um minuto depois: nenhuma chamada.
  assert.equal(await resumir({ session_id: LIGADA }, { ambiente: AMBIENTE(), buscar, agora: t0 + INTERVALO_MINIMO_MS - 1 }), null);
  assert.equal(chamadas.length, 1);
  // Passado o minuto: confirma os avisos já mostrados e não pede o quadro de novo.
  const vazio = servidorDeResumo({ equipe: "Dados", membro: "José", avisos: [], minhas_encerradas_por_inatividade: [] });
  assert.equal(await resumir({ session_id: LIGADA }, { ambiente: AMBIENTE(), buscar: vazio.buscar, agora: t0 + INTERVALO_MINIMO_MS }), null, "sem novidade, nada entra na sessão");
  assert.deepEqual(vazio.chamadas[0].corpo, { lidos: [11], frentes: [6], com_quadro: false });
  // Meia hora depois o quadro volta a ser pedido.
  await resumir({ session_id: LIGADA }, { ambiente: AMBIENTE(), buscar: vazio.buscar, agora: t0 + INTERVALO_DO_QUADRO_MS });
  assert.equal(vazio.chamadas[1].corpo.com_quadro, true);
});

test("resumo: servidor fora do ar, erro ou resposta estranha não atrapalham nem repetem a chamada a cada mensagem", async () => {
  guardarToken("Piloto", "mural_piloto");
  ligarSessao(LIGADA, "consulta", "Piloto");
  let tentativas = 0;
  const cai = async () => {
    tentativas++;
    throw new Error("sem rede");
  };
  assert.equal(await resumir({ session_id: LIGADA }, { ambiente: AMBIENTE(), buscar: cai, agora: 5_000_000 }), null);
  assert.equal(await resumir({ session_id: LIGADA }, { ambiente: AMBIENTE(), buscar: cai, agora: 5_000_100 }), null);
  assert.equal(tentativas, 1);
  const erro = servidorDeResumo({ erro: "x" }, 500);
  assert.equal(await resumir({ session_id: LIGADA }, { ambiente: AMBIENTE(), buscar: erro.buscar, agora: 6_000_000 }), null);
  assert.equal(montarContexto({ equipe: "P", avisos: [], minhas_encerradas_por_inatividade: [], frentes: [{ minha: true, titulo: "só minha" }] }, true), null);
  // Sessão ligada a equipe sem token neste computador: não chama.
  ligarSessao(LIGADA, "consulta", "Sumiu");
  const { chamadas, buscar } = servidorDeResumo(RESUMO);
  assert.equal(await resumir({ session_id: LIGADA }, { ambiente: AMBIENTE(), buscar }), null);
  assert.equal(chamadas.length, 0);
});

test("resumo como processo: fica calado em sessão não ligada e com entrada ilegível", () => {
  const rodar = (entrada) => spawnSync("node", [path.join(AQUI, "resumo.mjs")], { input: entrada, encoding: "utf8", env: { ...process.env } });
  for (const entrada of [JSON.stringify({ session_id: FORA, prompt: "oi" }), "isto não é json", ""]) {
    const r = rodar(entrada);
    assert.equal(r.status, 0);
    assert.equal(r.stdout, "");
  }
});

test("a ponte anota na sessão as frentes que ela publica e tira as que encerra", async () => {
  guardarToken("Piloto", "mural_piloto");
  ligarSessao(LIGADA, "compartilhada", "Piloto");
  const responder = (corpo) => async () => new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result: { content: [{ type: "text", text: JSON.stringify(corpo) }] } }), { status: 200 });
  const usar = async (nome, argumentos, corpo) => {
    decidir(evento(LIGADA, PREFIXO_DAS_FERRAMENTAS + nome, argumentos));
    return tratar(chamada(nome, argumentos), { ...pelaSessao, buscar: responder(corpo) });
  };
  await usar("publicar_frente", { titulo: "A" }, { frente: { id: 41 } });
  await usar("publicar_frente", { titulo: "B" }, { frente: { id: 42 } });
  await usar("consultar_quadro", {}, { frentes: [{ id: 99 }] });
  assert.deepEqual(lerSessao(LIGADA).frentes, [41, 42]);
  await usar("encerrar_frente", { id: 41 }, { encerrada: 41 });
  assert.deepEqual(lerSessao(LIGADA).frentes, [42]);
  assert.match(rodarComando("parar", LIGADA, pastaDeDados()), /a frente que esta sessão publicou continua aberta/);
});

test("filtro: segredos e documentos pessoais são barrados sem repetir o trecho; resumo comum passa", () => {
  const barrados = [
    "o token é mural_" + "a".repeat(43),
    "use convite_" + "b".repeat(24),
    "-----BEGIN RSA PRIVATE KEY-----",
    "chave sk-" + "c".repeat(30),
    "ghp_" + "d".repeat(36),
    "postgres://usuario:segredo@servidor/banco",
    "senha: Abc12345xyz",
    "password=Hunter2Hunter2",
    "CPF 123.456.789-09",
    "CNPJ 12.345.678/0001-95",
    "eyJ" + "e".repeat(20) + "." + "f".repeat(20) + "." + "g".repeat(10),
  ];
  for (const texto of barrados) {
    const motivo = motivoParaBarrar({ titulo: "x", detalhe: texto });
    assert.ok(motivo, `devia barrar: ${texto.slice(0, 12)}`);
    assert.ok(!motivo.includes(texto), "o motivo não repete o trecho barrado");
  }
  const comuns = [
    { titulo: "Trocar a renovação do token no login", detalhe: "token: renovação a cada hora; senha: fluxo de recuperação" },
    { titulo: "Migration 006", areas: ["src/equipe.ts"], repositorio: "https://github.com/exemplo/projeto" },
    { texto: "Vou mexer na tela de preços até 15/01/2027, ramal 1234" },
    {},
  ];
  for (const argumentos of comuns) assert.equal(motivoParaBarrar(argumentos), null, JSON.stringify(argumentos));
});

test("filtro: termos proibidos pelo membro barram a publicação; o gancho nega e não deixa passe", async () => {
  guardarToken("Piloto", "mural_piloto");
  writeFileSync(path.join(process.env.MURAL_COFRE, ARQUIVO_DE_TERMOS), "# clientes que não entram no Mural\nCliente Sigiloso\n\nab\n");
  assert.match(motivoParaBarrar({ titulo: "Carga do cliente sigiloso" }), /termo que o membro proibiu/);
  assert.equal(motivoParaBarrar({ titulo: "Carga do cliente" }), null);
  assert.equal(motivoParaBarrar({ titulo: "abacaxi" }), null, "termo curto demais não conta");

  ligarSessao(LIGADA, "compartilhada", "Piloto");
  const ruim = { titulo: "Ajuste", detalhe: "senha: Abc12345xyz" };
  const negado = decidir(evento(LIGADA, PREFIXO_DAS_FERRAMENTAS + "publicar_frente", ruim));
  assert.equal(negado.hookSpecificOutput.permissionDecision, "deny");
  assert.match(negado.hookSpecificOutput.permissionDecisionReason, /filtro local/);
  assert.ok(!negado.hookSpecificOutput.permissionDecisionReason.includes("Abc12345xyz"));
  const { chamadas, buscar } = espiaoComEquipe();
  const resposta = await tratar(chamada("publicar_frente", ruim), { ...pelaSessao, buscar });
  assert.equal(resposta.result.isError, true);
  assert.equal(chamadas.length, 0, "nada foi enviado");
  // Ler não passa pelo filtro: o filtro é do que sai.
  assert.equal(decidir(evento(LIGADA, PREFIXO_DAS_FERRAMENTAS + "consultar_quadro", { membro: "Cliente Sigiloso" })), null);
});
