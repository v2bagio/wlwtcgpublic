// Administrative overview extension. The RPC enforces the administrator role.
(() => {
  function el(tag, text) {
    const element = document.createElement(tag);
    if (text !== undefined) element.textContent = text;
    return element;
  }

  function attach(heading) {
    if (heading.textContent !== "Visão geral" || heading.parentElement.querySelector(".admin-card-counts")) return;
    const menu = el("details");
    menu.className = "admin-card-counts";
    menu.style.marginBlock = "12px";
    const title = el("summary", "Cartas geradas");
    title.style.cursor = "pointer";
    const body = el("div");
    menu.append(title, body);
    heading.after(menu);
    let request = 0;

    async function fetchCounts() {
      const ticket = ++request;
      body.textContent = "Carregando…";
      try {
        const rows = [];
        for (let offset = 0; ; offset += 500) {
          const { data, error } = await db.rpc("app_admin_card_counts")
            .order("species").order("rarity").order("art").range(offset, offset + 499);
          if (error) throw error;
          if (ticket !== request || !menu.isConnected) return;
          rows.push(...data);
          if (data.length < 500) break;
        }
        const select = el("select");
        const label = el("label", "Agrupar por ");
        label.append(select);
        const table = el("table");
        table.style.cssText = "width:100%;margin-top:12px;text-align:left";
        for (const [key, name] of [["species","Espécie"],["rarity","Raridade"],["art","Estilo de arte"],["all","Espécie × raridade × arte"]]) select.add(new Option(name,key));
        function render() {
          const groups = new Map();
          for (const row of rows) {
            const rarity = rarityLabel(row.rarity,false);
            const key = select.value === "all" ? [row.species,rarity,row.art].join(" · ") : select.value === "rarity" ? rarity : row[select.value];
            groups.set(key,(groups.get(key) || 0) + Number(row.amount));
          }
          table.replaceChildren();
          const head = table.createTHead().insertRow();
          head.append(el("th","Grupo"),el("th","Cartas"));
          const list = table.createTBody();
          for (const [key,count] of [...groups].sort((a,b)=>b[1]-a[1] || a[0].localeCompare(b[0],"pt-BR"))) {
            const row = list.insertRow();
            row.insertCell().textContent = key;
            row.insertCell().textContent = count;
          }
        }
        select.onchange = render;
        render();
        body.replaceChildren(el("p","Total de cartas: " + rows.reduce((sum,r)=>sum+Number(r.amount),0)),label,table);
      } catch {
        const retry = el("button","Tentar novamente");
        retry.onclick = fetchCounts;
        body.replaceChildren(el("p","Não foi possível carregar os totais."),retry);
      }
    }
    menu.ontoggle = () => { if (menu.open) fetchCounts(); else ++request; };
  }

  function inspect(node) {
    if (!(node instanceof Element)) return;
    if (node.matches(".section-title")) attach(node);
    node.querySelectorAll(".section-title").forEach(attach);
  }
  const root = document.getElementById("root");
  new MutationObserver(records => {
    for (const record of records) record.addedNodes.forEach(inspect);
  }).observe(root,{childList:true,subtree:true});
  inspect(root);
})();