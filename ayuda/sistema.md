# Sistema: usuarios, accesos y actividad

Esta parte solo la ve Sergio. Explica cómo se gestionan los usuarios, los accesos y el histórico de actividad.

## Usuarios (Configuración → Usuarios)

Aquí se da de alta a cada persona y se le pone su rol, su contraseña y su PIN.

Las personas salen en tarjetas, agrupadas por rol y con un color para cada rol. Cada tarjeta muestra el nombre, el usuario y si tiene PIN y ficha de trabajador. Si falta el PIN, sale «Sin PIN» en naranja. Arriba hay un buscador y filtros por rol, «Sin PIN», «Con ficha» y «Sin ficha». Pulsa una persona para abrir su ficha a la derecha, con tres bloques: Datos, Ficha de trabajador y Acceso. «¿Cómo funciona?» explica cada campo.

### Dar de alta a alguien

1. Pulsa «+ Nuevo usuario», arriba a la derecha. Se abre una ficha vacía.
2. Escribe nombre y apellido, el usuario (sin espacios), el rol, la contraseña (mínimo 6 caracteres) y, si va a usar la app móvil, un PIN de 4 cifras.
3. Si es comercial, en **Filtro comercial** pon su nombre tal como sale en Rentman: solo verá sus proyectos. Este campo solo sale con el rol Comercial.
4. Pulsa «Crear usuario».

### Dar a un trabajador su perfil

1. Si ya tiene usuario, abre su ficha, elige su nombre en **Ficha de trabajador** y pulsa «Guardar cambios»: le sale «Mi perfil» en la app y en el panel.
2. Si no tiene, créalo con el rol «Trabajador (solo su perfil)», su ficha y un PIN de 4 cifras. En el ordenador entra con «Entrar con PIN»; si prefieres que use usuario y contraseña, ponle también una.

Si no sale en la lista (por ejemplo, alguien de Dirección), añádelo antes en Personal → Bolsa de horas → «Añadir empleado»: búscalo en «Fuera de la plantilla» y pulsa «Volver». Desde entonces sale también en la Bolsa.

Cada ficha solo puede estar en un usuario. Las tablets de departamento no llevan ficha.

### Tablet de fichaje de la nave

1. Crea un usuario (por ejemplo «fichaje») con el rol «Tablet de fichaje» y un PIN de 4 cifras. No hace falta contraseña.
2. En la tablet, abre la app, teclea ese PIN y marca «Recordar en este dispositivo». Se queda en la pantalla de fichar.
3. En la tablet solo salen quienes tienen usuario con PIN enlazado a su ficha. Cada uno ficha con su propio PIN.

### Cambiar algo

- **Contraseña o PIN:** abre su ficha, escribe el nuevo en el bloque Acceso y pulsa «Guardar cambios». «Quitar PIN» le quita el que tiene. Al cambiar o quitar un PIN, los móviles que lo tenían recordado tendrán que volver a teclearlo.
- **Usuario de acceso:** se puede cambiar; esa persona tendrá que entrar con el nuevo.
- **Borrar usuario** (abajo en su ficha): quita el acceso. Si solo quieres que deje de entrar sin perder nada, mejor desactívalo (ver abajo).
- Cada PIN tiene que ser distinto, porque al entrar con PIN el sistema reconoce a la persona solo por él.

| Rol | Para quién |
| --- | --- |
| Dirección | Gerencia |
| Contabilidad | Administración |
| Logística | Responsables de logística y almacén |
| Comercial | Comerciales |
| Tablet Lavandería / Tablet Office | La tablet de cada departamento (solo app) |
| Mantenimiento | Equipo de mantenimiento (solo app) |
| Trabajador | Cada trabajador, con su propio PIN: solo ve «Mi perfil» y la Ayuda, en el móvil o en el ordenador |
| Tablet de fichaje | La tablet de la nave donde se ficha. Solo muestra la pantalla de fichar |

## Actividad y accesos (Configuración → Actividad y accesos)

Se ve dentro del panel, como cualquier otra pantalla. Las pestañas van arriba.

### Pestañas

| Pestaña | Para qué sirve |
| --- | --- |
| Resumen | Por persona: último acceso y desde qué dispositivo, días activo, tiempo de uso aproximado, entradas, pantallas, fichas, cambios, descargas, errores y lo que más usa. Pulsa una persona para ver su línea de tiempo |
| Línea de tiempo | Todo lo que ha pasado, filtrable por persona, tipo (entradas, pantallas, fichas, cambios, descargas) y fechas |
| Por proyecto | Quién ha abierto o tocado un proyecto, una factura, una incidencia o un usuario |
| Alertas | Avisos de accesos raros, con «Marcar revisada» y «Ver su actividad» |
| Accesos | Usuarios (activo, solo consulta), dispositivos recordados y sesiones abiertas |
| Permisos | Qué ve cada rol en el menú |

### Qué se registra

- **Entradas** (con contraseña, PIN, dispositivo recordado o Face ID), intentos fallidos y salidas.
- **Pantallas** que se abren y **fichas** (un proyecto, una factura, una incidencia, un trabajador).
- **Cambios:** cada cosa que se guarda, en lenguaje normal y sobre qué proyecto o factura. También los intentos bloqueados de los usuarios de solo consulta.
- **Descargas** de archivos (PDF, fotos, Excel).
- Desde qué dispositivo, si fue panel, móvil o tablet, y la IP.
- No se guardan contraseñas, PIN ni el contenido de lo que se escribe.
- El detalle se guarda 12 meses; el resumen de cada día se queda siempre.

### Alertas

Salta una alerta (y un aviso al móvil de Dirección, si tiene activados los avisos en app → Avisos) cuando:

- alguien entra entre las 22:00 y las 7:00;
- alguien entra desde un dispositivo que no había usado en 90 días;
- hay 3 o más intentos de entrada fallidos en 15 minutos;
- alguien abre o descarga 15 archivos o más en 10 minutos.

### Control de accesos

- **Desactivar a alguien:** quita la marca «Activo». No podrá entrar de ninguna forma, se le cierran las sesiones abiertas y se olvidan sus dispositivos. Su historial se conserva. Para volver a dejarle entrar, marca otra vez «Activo».
- **Solo consulta:** marca la casilla. Ve lo mismo que su rol; de Configuración solo ve su Apariencia, y el servidor rechaza cualquier otro cambio que intente. José Márquez está así.
- **Olvidar un dispositivo:** útil si alguien pierde el móvil; tendrá que volver a teclear su PIN.
- **Cerrar una sesión:** saca a esa persona en ese dispositivo.
- Las sesiones abiertas se pierden al publicar una versión nueva de ORUM Central.

## Configuración: todos los ajustes y el botón ⚙

**Configuración → Todos los ajustes** junta en tarjetas todo lo configurable, por áreas:
- **Mi cuenta:** Apariencia y Calendario de Google.
- **Financiero:** Facturas de proveedores, Cuentas de gasto y Pagos anuales.
- **Personal:** Departamentos, Tarifas de extras (la pestaña «Tarifas y ajustes» de Aprobar y pagar extras) y Bolsa de horas.
- **Operaciones:** Ranking de conductores (límites de velocidad y pesos).
- **Sistema:** Usuarios, Actividad y accesos y Sincronización con Rentman.

Cada tarjeta abre la pantalla de siempre; esas pantallas siguen también en su sitio de antes.

Solo para Sergio: en las pantallas de datos que tienen ajustes propios sale arriba el botón **⚙ Configurar**. Te lleva a esos ajustes. Allí, en el mismo sitio, sale **«← Volver a …»** con el nombre de la pantalla de la que venías: púlsalo para regresar, ya con los cambios. En Aprobar y pagar extras y en Ranking de conductores los ajustes están en la misma pantalla, así que el botón abre directamente esa parte. Sale en:
- Facturas Proveedores: departamento y tipo de gasto de cada proveedor.
- Cierre mensual y Holded: cuentas de gasto.
- Resumen financiero: pagos anuales.
- Nóminas, Informe, Análisis, Histórico y Comparador de Personal: departamentos.
- Aprobar y pagar extras, y Extras: tarifas de extras.
- Bolsa de horas: saldos.
- Ranking de conductores: sus ajustes.

## Chat

Puedes eliminar cualquier mensaje del chat con el botón 🗑 (pasando el ratón por el mensaje en el ordenador, o manteniéndolo pulsado en el móvil): desaparece para todos al momento, con su foto. Si alguien lo había citado, en su respuesta sale «Mensaje eliminado». Nadie más ve esa opción.

## Calendario: conexión con Google

Para que aparezca el botón «Conectar con Google», el servidor necesita un cliente de Google configurado:

1. En Google Cloud Console (con la cuenta de la empresa), crea un proyecto, activa la **Google Calendar API** y configura la pantalla de consentimiento (si la empresa usa Google Workspace, tipo **Interno**).
2. Crea unas credenciales **ID de cliente de OAuth → Aplicación web**, con este URI de redirección: `https://<dominio de ORUM Central>/api/calendario/google/vuelta`.
3. En Railway, añade las variables **GOOGLE_CLIENT_ID** y **GOOGLE_CLIENT_SECRET** y espera a que se publique.

Cada persona conecta después su propio calendario desde el Calendario. Tú ves las reuniones y visitas de todos los que lo hayan conectado.

**Rutas y la Bolsa de horas:** Rutas reconoce sola a cada chofer en la Bolsa por su nombre («Jesus Aguilera» = «AGUILERA MARTIN, JESUS»). Si alguien de vacaciones no sale en la banda de Rutas, puede que su nombre en la lista de choferes no coincida con el de nómina: corrígelo en la lista de choferes o pide que se empareje a mano.

## Estado Sincronización

Configuración → Estado Sincronización (se abre en otra pestaña) muestra cuántos registros hay de cada tipo y cuándo se sincronizó cada tabla por última vez. Es lo primero que hay que mirar cuando alguien dice que un dato de Rentman no aparece.
