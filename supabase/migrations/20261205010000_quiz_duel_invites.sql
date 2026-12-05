create schema if not exists duel_private;
revoke all on schema duel_private from public, anon, authenticated;

create table duel_private.rooms (
  code text primary key,
  host_id uuid not null, guest_id uuid,
  created_at timestamptz not null default now(),
  started_at timestamptz,
  game_id uuid not null default gen_random_uuid(),
  questions jsonb not null,
  answers jsonb not null default '{}',
  rematch_votes uuid[] not null default '{}'
);
create index duel_host_recent on duel_private.rooms(host_id, created_at desc);
create index duel_expiry on duel_private.rooms(created_at);
revoke all on duel_private.rooms from public, anon, authenticated;

create function duel_private.draw() returns jsonb
language sql set search_path = '' as $$
  with eligible as (
    select q.question_text, jsonb_agg(jsonb_build_object('id',o.id,'text',o.option_text)
      order by o.id) options, min(o.id::text) filter(where o.is_correct) correct
    from public.quiz_questions q join public.quiz_answer_options o on o.question_id=q.id
    where q.is_active group by q.id,q.question_text
    having count(*) >= 2 and count(*) filter(where o.is_correct)=1
    order by random() limit 5
  ) select jsonb_agg(to_jsonb(e) order by random()) from eligible e
$$;

create function public.quiz_duel(p_action text, p_code text default '', p_game uuid default null,
  p_round int default null, p_option uuid default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  player uuid := auth.uid();
  room duel_private.rooms;
  moment timestamptz;
  idx int; phase text; seat text; deadline timestamptz;
  question jsonb; picks jsonb; points int[] := array[0,0]; i int; limit_round int;
begin
  if player is null then raise exception 'LOGIN'; end if;
  if p_action='create' then
    perform pg_advisory_xact_lock(hashtextextended(player::text,317));
    delete from duel_private.rooms where created_at < now()-interval '1 day';
    select * into room from duel_private.rooms where host_id=player and guest_id is null
      and created_at > now()-interval '15 minutes' order by created_at desc limit 1 for update;
    if not found then
      if (select count(*) from duel_private.rooms where host_id=player and created_at>now()-interval '1 hour')>=12
        then raise exception 'LIMIT'; end if;
      insert into duel_private.rooms(code,host_id,questions)
        values(upper(left(replace(gen_random_uuid()::text,'-',''),12)),player,duel_private.draw()) returning * into room;
      if jsonb_array_length(room.questions)<>5 then raise exception 'QUESTIONS'; end if;
    end if;
  else
    select * into room from duel_private.rooms where code=upper(trim(p_code)) for update;
    if not found or room.created_at < now()-interval '1 day' then raise exception 'ROOM'; end if;
    if p_action='join' and room.guest_id is null and player<>room.host_id then
      if room.created_at < now()-interval '15 minutes' then raise exception 'EXPIRED'; end if;
      update duel_private.rooms set guest_id=player,started_at=clock_timestamp() where code=room.code returning * into room;
    end if;
    if player<>room.host_id and player is distinct from room.guest_id then raise exception 'ROOM'; end if;
  end if;
  moment:=clock_timestamp();
  seat:=case when player=room.host_id then 'host' else 'guest' end;
  if room.started_at is null then
    if moment>=room.created_at+interval '15 minutes' then raise exception 'EXPIRED'; end if;
    return jsonb_build_object('phase','waiting','code',room.code);
  end if;
  idx:=least(5,floor(extract(epoch from moment-room.started_at)/32)::int);
  if p_action='rematch' and idx=5 and p_game=room.game_id and not player=any(room.rematch_votes) then
    update duel_private.rooms set rematch_votes=array_append(rematch_votes,player) where code=room.code returning * into room;
    if cardinality(room.rematch_votes)=2 then
      update duel_private.rooms set questions=duel_private.draw(), started_at=moment, created_at=moment,
        game_id=gen_random_uuid(), answers='{}',rematch_votes='{}' where code=room.code returning * into room;
      idx:=0;
    end if;
  end if;
  question:=room.questions->idx;
  picks:=coalesce(room.answers->idx::text,'{}'::jsonb);
  deadline:=room.started_at+make_interval(secs=>32*idx+25);
  if p_action='answer' and idx<5 and p_round=idx and p_game=room.game_id and moment<deadline
    and not picks ? seat then
    if not exists(select from jsonb_array_elements(question->'options') o where o->>'id'=p_option::text)
      then raise exception 'OPTION'; end if;
    picks:=picks||jsonb_build_object(seat,p_option);
    update duel_private.rooms set answers=jsonb_set(answers,array[idx::text],picks) where code=room.code returning * into room;
  end if;
  phase:=case when idx=5 then 'done' when moment>=deadline or (picks ? 'host' and picks ? 'guest') then 'reveal' else 'play' end;
  limit_round:=case when phase='reveal' then idx else idx-1 end;
  for i in 0..limit_round loop
    if room.answers->i::text->>'host'=room.questions->i->>'correct' then points[1]:=points[1]+1; end if;
    if room.answers->i::text->>'guest'=room.questions->i->>'correct' then points[2]:=points[2]+1; end if;
  end loop;
  return jsonb_build_object('code',room.code,'game',room.game_id,'round',idx,'phase',phase,
    'question',question->>'question_text','options',question->'options','choice',picks->seat,
    'correct',case when phase='reveal' then question->>'correct' end,
    'seconds',greatest(0,ceil(extract(epoch from deadline-moment))+case when phase='reveal' then 7 else 0 end),
    'mine',points[case when seat='host' then 1 else 2 end],'theirs',points[case when seat='host' then 2 else 1 end],
    'voted',player=any(room.rematch_votes));
end $$;
revoke all on function public.quiz_duel(text,text,uuid,int,uuid) from public,anon;
grant execute on function public.quiz_duel(text,text,uuid,int,uuid) to authenticated;