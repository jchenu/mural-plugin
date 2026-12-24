// Liga, desliga e mostra o estado do Mural NESTA sessão. É chamado só pelos comandos que o
// membro digita (/mural:compartilhar, /mural:consultar, /mural:parar, /mural:estado e os de equipe).
// Sai sempre com código zero: código diferente abortaria o comando sem explicar nada.
// Não fala com a rede: escolher a equipe da sessão é uma anotação local.
import { desligarSessao, idValido, lerSessao, ligarSessao, pedirCriacao, pedirEntrada } from "./estado.mjs";
import { equipesDoMembro, nomeGuardado, tokenDaEquipe } from "./cofre.mjs";

const [acao, id, dados, ...resto] = process.argv.slice(2);
// A pasta de dados do plugin vem do comando, para ser a mesma que o gancho e a ponte usam.
if (dados) process.env.MURAL_DADOS = dados;
const pedida = resto.join(" ").trim();

function responder(texto) {
  process.stdout.write(texto + "\n");
}

function listaDeEquipes() {
  const nomes = equipesDoMembro().map((n) => n ?? "a sua equipe atual");
  return nomes.length > 0 ? nomes.join(", ") : "nenhuma";
}

// Sessão ligada sem nome de equipe (ligada antes de haver várias) fala com a equipe padrão.
function nomeDaEquipeDaSessao(sessao) {
  return sessao.equipe ?? tokenDaEquipe(null).equipe ?? null;
}

/** Decide a qual equipe a sessão vai ser ligada. Devolve { equipe } ou { recusa }. */
function escolherEquipe() {
  const equipes = equipesDoMembro();
  if (pedida) {
    const nome = nomeGuardado(pedida);
    if (nome) return { equipe: nome };
    return { recusa: `Você não está na equipe "${pedida}" neste computador. Suas equipes: ${listaDeEquipes()}. Nada foi alterado.` };
  }
  if (equipes.length === 0) {
    return { recusa: "Você ainda não está em nenhuma equipe neste computador. Entre com /mural:entrar seguido do código de convite. Nada foi alterado." };
  }
  if (equipes.length > 1) {
    return { recusa: `Você está em mais de uma equipe: ${listaDeEquipes()}. Diga em qual ligar esta sessão, por exemplo /mural:compartilhar ${equipes.find((n) => n) ?? "Nome"}. Nada foi alterado.` };
  }
  return { equipe: equipes[0] };
}

function ligar(modo) {
  const escolha = escolherEquipe();
  if (escolha.recusa) return responder("Mural NÃO foi ligado nesta sessão. " + escolha.recusa);
  ligarSessao(id, modo, escolha.equipe);
  const naEquipe = escolha.equipe ? ` com a equipe ${escolha.equipe}` : "";
  responder(
    modo === "compartilhada"
      ? `Mural LIGADO nesta sessão${naEquipe}, em modo compartilhado: a pedido do membro, esta sessão pode ler o quadro dessa equipe e publicar nele. ` +
          "Vale só para esta sessão e só para essa equipe. Para desligar: /mural:parar."
      : `Mural LIGADO nesta sessão${naEquipe}, em modo só consulta: a pedido do membro, esta sessão pode ler o quadro dessa equipe, mas não publica nada. ` +
          "Vale só para esta sessão e só para essa equipe. Para desligar: /mural:parar.",
  );
}

if (!idValido(id)) {
  responder("Mural: não consegui identificar esta sessão; nada foi alterado. A sessão continua fora do Mural.");
} else if (acao === "compartilhar") {
  ligar("compartilhada");
} else if (acao === "consultar") {
  ligar("consulta");
} else if (acao === "parar") {
  const abertas = lerSessao(id)?.frentes?.length ?? 0;
  const estava = desligarSessao(id);
  const lembrete =
    abertas > 0
      ? ` Atenção: ${abertas === 1 ? "a frente que esta sessão publicou continua aberta" : `as ${abertas} frentes que esta sessão publicou continuam abertas`} no quadro; sem atividade, o servidor as encerra sozinho em alguns dias.`
      : "";
  responder(estava ? "Mural DESLIGADO nesta sessão: ela não lê nem publica mais no quadro da equipe." + lembrete : "O Mural já estava desligado nesta sessão.");
} else if (acao === "pedir-entrada") {
  pedirEntrada(id);
  responder("Pedido de entrada registrado: o membro digitou /mural:entrar nesta sessão. Vale para uma chamada de entrar_na_equipe, nos próximos minutos.");
} else if (acao === "pedir-criacao") {
  pedirCriacao(id);
  responder("Pedido de criação registrado: o membro digitou /mural:criar-equipe nesta sessão. Vale para uma chamada de criar_equipe, nos próximos minutos.");
} else if (acao === "equipes") {
  const sessao = lerSessao(id);
  const ligada = sessao ? (nomeDaEquipeDaSessao(sessao) ?? "a sua equipe atual") : null;
  responder(
    `Equipes do membro neste computador: ${listaDeEquipes()}. ` +
      (ligada ? `Esta sessão está ligada a: ${ligada} (${sessao.modo === "consulta" ? "só consulta" : "compartilhada"}).` : "Esta sessão não está ligada a nenhuma equipe."),
  );
} else if (acao === "estado") {
  const sessao = lerSessao(id);
  const nome = sessao ? nomeDaEquipeDaSessao(sessao) : null;
  const naEquipe = nome ? ` com a equipe ${nome}` : "";
  responder(
    !sessao
      ? "Mural desligado nesta sessão (o padrão): nada desta sessão vai para a equipe e nada da equipe entra aqui."
      : sessao.modo === "consulta"
        ? `Mural ligado nesta sessão${naEquipe} em modo só consulta: lê o quadro, não publica.`
        : `Mural ligado nesta sessão${naEquipe} em modo compartilhado: lê o quadro e publica nele.`,
  );
} else {
  responder("Mural: ação desconhecida; nada foi alterado.");
}
