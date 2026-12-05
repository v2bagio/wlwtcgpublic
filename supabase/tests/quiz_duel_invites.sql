begin;
do $test$
declare a uuid:=gen_random_uuid(); b uuid:=gen_random_uuid(); r jsonb; c text; g uuid; opt uuid; i int;
begin
perform set_config('request.jwt.claim.sub',a::text,true);
r:=public.quiz_duel('create'); c:=r->>'code'; assert r->>'phase'='waiting';
perform set_config('request.jwt.claim.sub',b::text,true);
r:=public.quiz_duel('join',c); g:=(r->>'game')::uuid;
for i in 0..4 loop
update duel_private.rooms set started_at=clock_timestamp()-make_interval(secs=>i*32) where code=c;
select (questions->i->>'correct')::uuid into opt from duel_private.rooms where code=c;
perform set_config('request.jwt.claim.sub',a::text,true);
r:=public.quiz_duel('answer',c,g,i,opt); assert r->>'correct' is null and r->>'phase'='play';
r:=public.quiz_duel('answer',c,g,i,gen_random_uuid()); assert r->>'choice'=opt::text;
perform set_config('request.jwt.claim.sub',b::text,true);
r:=public.quiz_duel('answer',c,g,i,opt); assert r->>'phase'='reveal' and (r->>'mine')::int=i+1;
end loop;
update duel_private.rooms set started_at=clock_timestamp()-interval '161 seconds' where code=c;
r:=public.quiz_duel('state',c); assert r->>'phase'='done' and r->>'mine'='5' and r->>'theirs'='5';
r:=public.quiz_duel('rematch',c,g); assert (r->>'voted')::boolean;
perform set_config('request.jwt.claim.sub',a::text,true);
r:=public.quiz_duel('rematch',c,g); assert r->>'phase'='play' and r->>'game'<>g::text and r->>'mine'='0';
end $test$;
select 'pass' as result;
rollback;