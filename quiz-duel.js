/* Loaded before the main game. The authenticated client is passed by QuizTab. */
function QuizDuel({ client, en }) {
  const h = React.createElement;
  const t = (pt, english) => en ? english : pt;
  const key = "wildlens.quiz.duel";
  const [open, setOpen] = React.useState(() => !!sessionStorage.getItem(key));
  const [code, setCode] = React.useState(() => sessionStorage.getItem(key) || "");
  const [input, setInput] = React.useState("");
  const [room, setRoom] = React.useState(null);
  const [error, setError] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [now, setNow] = React.useState(Date.now);
  const lock = React.useRef(false);
  const polling = React.useRef(false);
  const generation = React.useRef(0);

  function exit() {
    generation.current++;
    lock.current = false;
    sessionStorage.removeItem(key);
    setBusy(false); setRoom(null); setCode(""); setError(""); setOpen(false);
  }
  async function request(action, target, extra = {}) {
    if (lock.current || (action === "state" && polling.current)) return;
    const version = action === "state" ? generation.current : ++generation.current;
    if (action === "state") polling.current = true;
    else lock.current = true;
    if (action !== "state") setBusy(true);
    try {
      const {data, error: failure} = await client.rpc("quiz_duel", {
        p_action: action, p_code: target, ...extra
      });
      if (version !== generation.current) return;
      if (failure) throw failure;
      setError("");
      setRoom({...data, until: Date.now() + 1000 * (data.seconds || 0)});
      setNow(Date.now());
      setCode(data.code);
      sessionStorage.setItem(key, data.code);
    } catch (e) {
      if (version !== generation.current) return;
      const messages = {
        ROOM: t("Sala indisponível. Confira o código.", "Room unavailable. Check the code."),
        EXPIRED: t("O convite expirou. Crie outra sala.", "Invite expired. Create another room."),
        LIMIT: t("Limite de salas atingido. Tente mais tarde.", "Room limit reached. Try again later.")
      };
      setError(messages[e.message] || t("Falha na conexão. Tente novamente.", "Connection failed. Try again."));
      if (["ROOM","EXPIRED"].includes(e.message)) {
        sessionStorage.removeItem(key); setCode(""); setRoom(null);
      }
    } finally {
      if (action === "state") polling.current = false;
      if (version === generation.current) { lock.current = false; setBusy(false); }
    }
  }
  React.useEffect(() => {
    if (!open || !code) return;
    const sync = () => { if (!document.hidden) request("state", code); };
    sync();
    const poll = setInterval(sync, 2500);
    const tick = setInterval(() => setNow(Date.now()), 500);
    document.addEventListener("visibilitychange", sync);
    return () => {
      clearInterval(poll); clearInterval(tick);
      document.removeEventListener("visibilitychange", sync);
    };
  }, [open, code]);
  React.useEffect(() => () => { generation.current++; lock.current = false; }, []);
  const button = (label, click, disabled = false) =>
    h("button", {type:"button", onClick:click, disabled, className:"btn"}, label);
  const title = t("Duelo de quiz", "Quiz duel");
  if (!open) return button(title, () => setOpen(true));
  const items = [h("h3", null, title)];
  if (!code) {
    items.push(h("p", null, t("Convide alguém para cinco perguntas. Cada acerto vale um ponto no duelo.", "Invite someone for five questions. Each correct answer earns one duel point.")),
      button(t("Criar sala","Create room"), () => request("create",""), busy),
      h("label", null, t("Código da sala","Room code"), h("input", {value:input, maxLength:12, autoCapitalize:"characters", onChange:e=>setInput(e.target.value.trim().toUpperCase())})),
      button(t("Entrar","Join"), () => request("join", input), busy || !/^[A-F0-9]{12}$/.test(input)));
  } else if (!room || room.phase === "waiting") {
    items.push(h("p", null, t("Código para convidar seu adversário","Invite your opponent with this code")), h("strong", null, code),
      h("p", null, t("Aguardando o outro jogador. O convite vale por 15 minutos.", "Waiting for the other player. Invite valid for 15 minutes.")));
  } else {
    items.push(h("strong", null, t("Você","You")+" "+room.mine+" × "+room.theirs+" "+t("Adversário","Opponent")));
    if (room.phase === "done") {
      items.push(h("p", null, room.mine===room.theirs ? t("Empate!","Draw!") : room.mine>room.theirs ? t("Você venceu!","You won!") : t("Seu adversário venceu.","Your opponent won.")),
        button(room.voted ? t("Aguardando revanche…","Waiting for rematch…") : t("Pedir revanche","Request rematch"),
          () => request("rematch",code,{p_game:room.game}), busy || room.voted));
    } else {
      const seconds = Math.max(0, Math.ceil((room.until-now)/1000));
      const reveal = room.phase==="reveal";
      items.push(h("p", null, t("Rodada","Round")+" "+(room.round+1)+"/5 · "+seconds+" s"),
        h("h4", null, room.question));
      for (const option of room.options) {
        const prefix = reveal && option.id===room.correct ? "✓ " : option.id===room.choice ? "● " : "";
        items.push(button(prefix+option.text, () => request("answer", code, {p_game:room.game,p_round:room.round,p_option:option.id}), busy || reveal || !!room.choice || seconds===0));
      }
      if (reveal) items.push(h("p", null, t("Resposta correta: ","Correct answer: ")+room.options.find(o=>o.id===room.correct)?.text));
      else if (room.choice) items.push(h("p", null, t("Resposta registrada. Aguarde o resultado.", "Answer recorded. Waiting for the result.")));
    }
  }
  if (error) items.push(h("p",{role:"alert"},error));
  items.push(button(t("Fechar duelo","Close duel"),exit));
  return h("section",{className:"panel", "aria-label":title, style:{display:"grid",gap:"0.65rem",marginBlock:"1rem"}},...items);
}
