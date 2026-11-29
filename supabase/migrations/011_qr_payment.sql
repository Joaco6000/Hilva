-- 011: QR como medio de pago. Aplicar después de 010.
-- Solo amplía la lista permitida; conserva permisos, validación y datos.
begin;
do $migration$
declare signature text; definition text;
begin
 foreach signature in array array['public.ts_validate(jsonb)','public.ts_sell(bigint,jsonb,text,uuid,uuid)'] loop
  definition := pg_get_functiondef(signature::regprocedure);
  if position('''Efectivo'',''Transferencia'',''Tarjeta'',''QR''' in definition)>0 then
   continue;
  end if;
  if position('''Efectivo'',''Transferencia'',''Tarjeta''' in definition)=0 then
   raise exception 'Definición inesperada de %, revisar antes de actualizar', signature;
  end if;
  execute replace(definition,'''Efectivo'',''Transferencia'',''Tarjeta''','''Efectivo'',''Transferencia'',''Tarjeta'',''QR''');
 end loop;
end $migration$;
commit;
