(() => {
  const dialog = document.querySelector('#photo-panel');
  const form = dialog.querySelector('form');
  const status = dialog.querySelector('[role=status]');
  const list = dialog.querySelector('ul');
  const more = dialog.querySelector('[data-more]');
  let user, admin, offset;
  function data(result) {
    if (result.error) throw result.error;
    return result.data;
  }
  function action(button, work) {
    button.onclick = async () => {
      button.disabled = true;
      try { await work(); } catch (error) { status.textContent = error.message; }
      finally { button.disabled = false; }
    };
  }
  function addButton(item, title, work) {
    const button = document.createElement('button');
    button.textContent = title;
    item.append(' ', button);
    action(button, work);
    return button;
  }
  async function encode(blob) {
    const image = await createImageBitmap(blob);
    try {
      const ratio = Math.min(1, 1600 / Math.max(image.width, image.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(image.width * ratio));
      canvas.height = Math.max(1, Math.round(image.height * ratio));
      canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
      return canvas.toDataURL('image/jpeg', 0.78);
    } finally { image.close(); }
  }
  async function review(item, row, button) {
    const record = data(await db.from('photo_submissions').select('jpeg').eq('id',row.id).single());
    const input = await (await fetch('data:image/jpeg;base64,' + record.jpeg)).blob();
    const src = await encode(input);
    const image = document.createElement('img');
    image.alt = 'Foto enviada por ' + row.credit;
    image.style.cssText = 'display:block;max-width:100%;max-height:40vh';
    image.src = src;
    item.append(image);
    button.hidden = true;
    addButton(item, row.status === 'aceita' ? 'Concluir publicação' : 'Aprovar e publicar', async () => {
      if (row.status === 'pendente') {
        data(await db.rpc('review_submission',{p_id:row.id,p_accept:true,p_reason:null}));
        row.status = 'aceita';
      }
      const blob = await (await fetch(src)).blob();
      const path = 'submissions/' + row.id + '.jpg';
      const result = await db.storage.from('fotos').upload(path, blob, {contentType:'image/jpeg'});
      if (result.error && !/duplicate|already exists/i.test(result.error.message)) throw result.error;
      data(await db.rpc('publish_submission',{p_id:row.id}));
      await refresh();
      status.textContent = 'Foto publicada no catálogo.';
    });
    if (row.status === 'pendente') addButton(item,'Recusar',async () => {
      const reason = window.prompt('Motivo da recusa');
      if (!reason?.trim()) return;
      data(await db.rpc('review_submission',{p_id:row.id,p_accept:false,p_reason:reason}));
      await refresh();
    });
  }
  async function refresh(reset=true) {
    if (reset) { list.replaceChildren(); offset = 0; }
    let query = db.from('photo_submissions').select('id,credit,status,reason,species(scientific_name)').order('created_at',{ascending:false}).order('id');
    if (!admin) query = query.eq('author_id', user.id);
    const rows = data(await query.range(offset,offset+19));
    offset += rows.length;
    more.hidden = rows.length < 20;
    for (const row of rows) {
      const item = document.createElement('li');
      item.textContent = [row.species?.scientific_name,row.credit,row.status,row.reason].filter(Boolean).join(' · ');
      list.append(item);
      if (admin && ['pendente','aceita'].includes(row.status)) {
        const button = addButton(item,'Revisar foto',() => review(item,row,button));
      }
    }
  }
  action(more,() => refresh(false));
  dialog.querySelector('[data-close]').onclick = () => dialog.close();
  action(document.querySelector('#photo-open'),async () => {
    dialog.showModal();
    form.hidden = true; more.hidden = true; list.replaceChildren();
    status.textContent = 'Carregando…';
    user = data(await db.auth.getSession()).session?.user;
    if (!user) { status.textContent = 'Entre no jogo com sua conta para enviar fotos.'; return; }
    admin = data(await db.rpc('app_is_admin'));
    const select = form.elements.species;
    select.replaceChildren(new Option('Selecione a espécie',''));
    for (let start=0;;start+=200) {
      const species = data(await db.from('species').select('id,scientific_name').order('scientific_name').order('id').range(start,start+199));
      species.forEach(s => select.add(new Option(s.scientific_name,s.id)));
      if (species.length < 200) break;
    }
    form.hidden = false; status.textContent = '';
    await refresh();
  });
  form.onsubmit = async event => {
    event.preventDefault();
    const button = form.querySelector('[type=submit]');
    button.disabled = true;
    try {
      const file = form.elements.photo.files[0];
      if (file.size > 12*1024*1024) throw Error('O limite por arquivo é 12 MB.');
      const jpeg = (await encode(file)).split(',')[1];
      if (jpeg.length > 1400000) throw Error('Reduza a resolução da foto e tente novamente.');
      data(await db.from('photo_submissions').insert({credit:form.elements.credit.value.trim(),species_id:form.elements.species.value,consent:form.elements.consent.checked,jpeg}));
      form.reset(); status.textContent = 'Foto enviada para revisão.';
      await refresh();
    } catch (error) { status.textContent = error.message; }
    finally { button.disabled = false; }
  };
})();