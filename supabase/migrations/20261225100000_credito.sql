-- Cartão de crédito pago pelo app. Fica sozinho porque um valor novo só pode ser usado depois de gravado.
alter type public.forma_pagamento add value 'credito';
