// Liga, desliga e mostra o estado do Mural NESTA sessão. É chamado só pelos comandos que o
// membro digita (/mural:compartilhar, /mural:consultar, /mural:parar, /mural:estado).
// Sai sempre com código zero: código diferente abortaria o comando sem explicar nada.
import { desligarSessao, idValido, ligarSessao, modoDaSessao, pedirEntrada } from "./estado.mjs";

const [acao, id, dados] = process.argv.slice(2);
// A pasta de dados do plugin vem do comando, para ser a mesma que o gancho e a ponte usam.
if (dados) process.env.MURAL_DADOS = dados;

function responder(texto) {
  process.stdout.write(texto + "\n");
}

if (!idValido(id)) {
  responder("Mural: não consegui identificar esta sessão; nada foi alterado. A sessão continua fora do Mural.");
} else if (acao === "compartilhar") {
  ligarSessao(id, "compartilhada");
  responder(
    "Mural LIGADO nesta sessão, em modo compartilhado: a pedido do membro, esta sessão pode ler o quadro da equipe e publicar nele. " +
      "Vale só para esta sessão. Para desligar: /mural:parar.",
  );
} else if (acao === "consultar") {
  ligarSessao(id, "consulta");
  responder(
    "Mural LIGADO nesta sessão, em modo só consulta: a pedido do membro, esta sessão pode ler o quadro da equipe, mas não publica nada. " +
      "Vale só para esta sessão. Para desligar: /mural:parar.",
  );
} else if (acao === "parar") {
  const estava = desligarSessao(id);
  responder(estava ? "Mural DESLIGADO nesta sessão: ela não lê nem publica mais no quadro da equipe." : "O Mural já estava desligado nesta sessão.");
} else if (acao === "pedir-entrada") {
  pedirEntrada(id);
  responder("Pedido de entrada registrado: o membro digitou /mural:entrar nesta sessão. Vale para uma chamada de entrar_na_equipe, nos próximos minutos.");
} else if (acao === "estado") {
  const modo = modoDaSessao(id);
  responder(
    modo === null
      ? "Mural desligado nesta sessão (o padrão): nada desta sessão vai para a equipe e nada da equipe entra aqui."
      : modo === "consulta"
        ? "Mural ligado nesta sessão em modo só consulta: lê o quadro, não publica."
        : "Mural ligado nesta sessão em modo compartilhado: lê o quadro e publica nele.",
  );
} else {
  responder("Mural: ação desconhecida; nada foi alterado.");
}
