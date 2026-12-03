-- Chat (dic 2026): responder a un mensaje e hilos, como en WhatsApp.
--   responde_a: el mensaje que se cita al responder.
--   hilo_id: el primer mensaje de la conversación (el que tiene «💬 N respuestas»).
-- Si se borra el mensaje citado, la respuesta se queda sin cita.
alter table chat_mensajes add column if not exists responde_a bigint references chat_mensajes(id) on delete set null;
alter table chat_mensajes add column if not exists hilo_id bigint references chat_mensajes(id) on delete set null;
create index if not exists chat_mensajes_hilo on chat_mensajes (hilo_id, id) where hilo_id is not null;
