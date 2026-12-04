// Alpha onboarding and optional return-intent feedback.
(() => {
  const h = React.createElement;
  const Navigation = React.createContext(null);
  const Collection = HomeTab, Reveal = PackReveal, Feedback = FeedbackTab;

  HomeTab = function CollectionWithNavigation(props) {
    return h(Navigation.Provider,{value:props.onNavigate},h(Collection,props));
  };

  PackReveal = function FirstPack(props) {
    const navigate = React.useContext(Navigation);
    const [first,setFirst] = React.useState(false);
    const [error,setError] = React.useState(false);
    const en = props.lang === "en";
    React.useEffect(() => {
      let active = true;
      db.from("pack_openings").select("id",{head:true,count:"exact"}).then(({count,error}) => {
        if (active) setFirst(!error && count === 1);
      });
      return () => {active = false;};
    },[props.cards]);
    function play() {
      try {localStorage.setItem("wl_lastteam",JSON.stringify(props.cards.map(card=>card.card_id)));}
      catch {setError(true);return;}
      navigate("jogar");
    }
    return h("div",{className:"first-pack-flow"},h(Reveal,props),
      first && navigate && props.cards.length === 5 && h("div",{className:"pack-play-next panel"},
        h("button",{onClick:play},en?"Play with these 5 cards":"Jogar com estas 5 cartas"),
        error && h("p",{role:"status"},en?"Open Field Challenges to choose your team.":"Abra Desafios de Campo para escolher seu time.")));
  };

  function ReturnQuestion({lang}) {
    const en = lang === "en";
    const [answer,write] = React.useState("");
    const [state,status] = React.useState("");
    async function submit(event) {
      event.preventDefault();
      if (state === "busy" || answer.trim().length < 3) return;
      status("busy");
      try {
        const {error} = await db.rpc("app_send_feedback",{p_category:"outro",p_area:"Outro",
          p_message:answer.trim(),p_context:{question:"return_intent_v1"}});
        if (error) throw error;
        status("sent");
      } catch {status("error");}
    }
    return h("form",{className:"panel",onSubmit:submit},state==="sent"?
      h("p",{role:"status"},en?"Answer received. Thank you!":"Resposta recebida. Obrigado!"):
      h(React.Fragment,null,h("label",null,en?"What would you like to do next time you play? (optional)":"O que você gostaria de fazer na próxima vez que entrar? (opcional)",
        h("textarea",{rows:2,value:answer,maxLength:1000,style:{width:"100%"},onChange:e=>write(e.target.value)})),
        h("button",{disabled:state==="busy"||answer.trim().length<3},en?"Send answer":"Enviar resposta"),
        state==="error" && h("p",{role:"alert"},en?"Could not send. Try again.":"Não foi possível enviar. Tente novamente.")));
  }
  FeedbackTab = function AlphaFeedback(props) {
    return h(React.Fragment,null,h(Feedback,props),h(ReturnQuestion,{lang:props.lang}));
  };
})();