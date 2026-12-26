-- A melhoria de foto com IA saiu do app antes de ser ligada.
drop function public.reservar_melhoria(uuid);
drop function public.terminar_melhoria(uuid, boolean, integer, integer);
drop table privado.fotos_melhoradas;
delete from privado.configuracao where chave in ('modelo_foto', 'limite_fotos');
