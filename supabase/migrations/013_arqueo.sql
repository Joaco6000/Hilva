-- 013: arqueo de caja. Aplicar después de 011/012.
-- Solo amplía la lista de tipos permitidos y agrega la validación del arqueo.
-- Conserva permisos, datos y el resto de la validación. El arqueo no mueve stock ni efectivo:
-- guarda conteo, esperado y diferencia para auditar el cierre del turno.
begin;
do $migration$
declare signature text; definition text;
begin
 foreach signature in array array['public.ts_validate(jsonb)'] loop
  definition := pg_get_functiondef(signature::regprocedure);
  if position('''Arqueo''' in definition)>0 then
   continue;
  end if;
  if position('''Configuración de caja'')' in definition)=0 or position('then raise exception ''Caja inválida'';end if;' in definition)=0 then
   raise exception 'Definición inesperada de %, revisar antes de actualizar', signature;
  end if;
  definition := replace(definition,'''Configuración de caja'')','''Configuración de caja'',''Arqueo'')');
  definition := replace(definition,'then raise exception ''Caja inválida'';end if;','then raise exception ''Caja inválida'';end if; if m->>''type''=''Arqueo'' and (not public.ts_number(m->''counted'',0,9007199254740991) or not public.ts_number(m->''expected'',0,9007199254740991) or not public.ts_number(m->''difference'',-9007199254740991,9007199254740991) or m->>''amount''<>''0'' or jsonb_array_length(m->''lines'')<>0) then raise exception ''Arqueo inválido'';end if;');
  execute definition;
 end loop;
end $migration$;
commit;
