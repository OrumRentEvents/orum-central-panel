# Manual de Administración

Administración trabaja en ORUM Central, Rentman, Caja y Holded. Rentman es el origen de proyectos, facturas de venta y cobros; ORUM Central es donde se revisa, se aprueba y se cierra; Holded es la contabilidad y todo lo que llega allí pasa antes por una aprobación en ORUM Central.

Con el rol Contabilidad ves el menú Financiero y Personal (incluidas las pantallas Holded, Cuentas de gasto, Bolsa de horas y Aprobar y pagar extras), Calendario, Material recuperado e Incidencias. La Caja se abre desde Financiero → Caja, en otra pestaña.

## Rutina de trabajo

| Cuándo | Qué hace el sistema solo | Qué haces tú | Dónde |
| --- | --- | --- | --- |
| Al recibir una factura de proveedor | Lee la factura en cuanto se sube | Subirla, poner la forma de pago y, si es de un vehículo, la matrícula | Financiero → Facturas Proveedores, o la app móvil → Subir factura |
| Cada día, 6:00 | Vuelca a Holded las facturas de venta y cobros del día anterior | Revisar las listas de bloqueadas y descuadres | Financiero → Holded |
| Cada día, 7:00 | Prepara las facturas de gasto pagadas para aprobar | Aprobar cada una en «Por aprobar» (María) | Financiero → Holded |
| Cada día | — | Clasificar en Caja el método de cada cobro de Rentman | Caja → Caja Diaria |
| Cada día | — | Gestionar las solicitudes de devolución de fianza | Caja → Fianzas |
| Cuando Logística confirma material recuperado | — | Quitar el cargo del cliente en Rentman | Material recuperado + Rentman |
| Viernes, 8:00 | Envía el email de fianzas pendientes autorizadas | Hacer las devoluciones de fianza de la semana | Correo + Caja → Fianzas |
| Cada semana | — | Repasar vencidas, Control de pagos y Auditoría | Financiero |
| Fin de mes | — | Revisar el cierre del mes | Financiero → Cierre Mensual |

Los procesos automáticos también se pueden lanzar a mano con sus botones («Volcar ahora», «Preparar facturas nuevas ahora») si hace falta antes.

## Facturas de proveedores

Toda factura de gasto entra en ORUM Central subiéndola desde el panel o desde el móvil. Ya no se usa la carpeta de Drive. **Todas las facturas de gasto pasan por María**, que las revisa y las acepta en Holded.

### Paso a paso

1. **Subir la factura.**
    - En el ordenador: Financiero → Facturas Proveedores → «⬆️ Subir facturas». Arrastra uno o varios archivos (PDF, JPG, PNG o WebP) o haz clic para elegirlos.
    - En el móvil: app → «Subir factura o albarán». Haz fotos o elige archivos; «+ Otra hoja» junta varias fotos en un mismo documento.
    - Se pueden añadir varios a la vez, mezclando facturas y albaranes. Pulsa «Leer».
2. **Lectura automática.** El sistema reconoce si es factura o albarán y lee proveedor (por el NIF), número, fecha, base, IVA, retención y total. Todavía no guarda nada. Si falla, «Volver a intentar» usa el mismo archivo, y «Rellenar a mano» deja poner los datos.
3. **Revisar y dar el OK.** Con el documento delante, comprueba los datos (en amarillo, los dudosos) y corrige lo que haga falta. Se guarda al pulsar «OK, guardar». Además te pide:
    - **Pagada o Pendiente** y, si está pagada, con qué (Transferencia, Tarjeta, Domiciliación, Efectivo, PayPal u Otro). Las pendientes no se preparan para Holded hasta que se ponga la forma de pago.
    - **Matrícula**, si el gasto es de un vehículo (taller, neumáticos, ITV…). Si la factura trae la matrícula, sale ya propuesta.
    - **Sumar al stock o no** (solo Leo, Jesús, Rafa y Sergio): si se suma, se comprueba a qué artículo del Inventario va cada línea y cuánto entra.
4. **Revisar las lecturas dudosas.** En el Listado, la tarjeta «A revisar (confianza media/baja)» reúne las lecturas que el sistema no tiene claras. Ábrelas con el icono de factura escaneada, compáralas con el documento y corrige con el lápiz lo que haga falta. «Ver errores» lista los archivos que no se pudieron leer.
    - **Diseño nuevo (de momento solo Sergio):** la pantalla abre en el **mes en curso** (flechas para cambiar de mes o «Todo el año»). Pestañas: Resumen del mes, Facturas, Proveedores, Vehículos y Análisis. Arriba salen cuatro tarjetas con lo pendiente de todas las fechas (por revisar, sin forma de pago, pendientes de Holded y gastos de vehículo sin matrícula): al pulsarlas se abre la lista. Al pulsar una factura se abre su ficha a la derecha, con el PDF y todos los datos para corregir (se guardan al cambiarlos).
    - **En la ficha de la factura:** el visor tiene «Ajustar», «Ancho», acercar/alejar y girar (para fotos hechas de lado). «Marcar como revisada» quita la factura de «Por revisar» cuando ya la has comprobado. El proveedor se elige de la lista mientras escribes (si escribes uno que no existe, avisa antes de crearlo). «Web (para el logo)» pone el logo del proveedor (la IA la lee de la factura cuando aparece). **Notas:** cuadro para cualquier aclaración; las facturas con nota llevan un icono en el listado.
    - **Departamento:** en la ficha de la factura, el desplegable «Departamento» clasifica el gasto (solo Dirección y Contabilidad). Se aplica al proveedor: todas sus facturas, las de antes y las que lleguen, pasan a ese departamento. También se cambia en la lista de Facturas pulsando el departamento de una línea: sale el desplegable ahí mismo. El botón **«Sin clasificar»** de Facturas muestra las facturas cuyo proveedor aún no tiene departamento. Para repartir un proveedor entre varios departamentos (p. ej. 50 % Office y 50 % Lavandería) se sigue usando Configuración → Facturas Proveedores; en la ficha se ve el reparto.
    - **Posibles duplicadas:** tarjeta y filtro con las facturas de misma fecha, mismo importe y número casi igual (la IA a veces lee una I por un 1 o añade el año delante). Abre una, compara con la otra y elimina la que sobra; si son distintas (dos peajes del mismo día), pulsa «No es duplicada».
    - **Gastos de vehículo:** al subir la factura el sistema lee también el **tipo de gasto** (combustible, AdBlue, neumáticos, reparación, revisión, ITV, seguro, lavado, peajes y parking, renting u otro) y los litros. Con la matrícula, el gasto sale en la ficha del vehículo (Vehículos → ficha → Gastos). Las gasolineras llegan con un ticket por repostaje.
5. **Aprobar en Holded (María).** Cada mañana a las 7:00 las facturas pagadas pasan a Financiero → Holded → «Por aprobar». Para cada una: abre el PDF, comprueba base, IVA y total, revisa la cuenta de gasto propuesta, elige «Pagada el» y la tesorería, y pulsa «Aceptar». La factura entra en Holded aprobada, pagada y con el PDF adjunto, y en Facturas Proveedores se marca sola la casilla «Contabilizada».

- **Factura ya subida:** si subes una factura que ya está (mismo número, fecha e importe), avisa «Ya estaba subida» y no la guarda otra vez, aunque la IA haya leído el nombre o el NIF del proveedor algo distinto.
- **Factura que ya estaba sin archivo:** si subes una factura que ya existe pero no tenía documento, el archivo se le adjunta en lugar de crear una duplicada.
- **Abonos de proveedor:** siguen el mismo camino que una factura.
- **Cuotas de leasing:** llegan a «Por aprobar» repartidas en amortización (524 del contrato), intereses (66230000) y seguro (625 del contrato). María solo comprueba los importes y acepta; si el contrato es nuevo, sus cuentas se crean solas en Holded.
- **Borrar una factura** (botón 🗑️): solo Dirección, y solo si todavía no está en Holded.
- **Pendientes de pago:** las que no tienen forma de pago esperan en Holded → «Pendiente de asignar pago», donde también se puede elegir.
- **Contabilizada:** la casilla «C» del listado no se marca a mano; se marca sola cuando María acepta la factura en Holded. Los filtros «Contabilizada» y «Forma de pago» sirven para ver lo que falta.
- **Tarjeta:** «Tarjeta» es la tarjeta de empresa. En Holded esos pagos van a la cuenta 55500001 Tarjeta empresa, y a fin de mes, cuando el banco carga la tarjeta, María pasa ese importe al banco.

### Albaranes (proveedores que facturan a final de mes)

Algunos proveedores entregan con albarán y mandan una sola factura a final de mes. El albarán se sube para que quede constancia y **queda pendiente hasta que llega su factura**. Un albarán **no cuenta como gasto**: no suma en el resumen del mes, no va a Holded ni sale en los gastos de los vehículos. Lo que cuenta es la factura.

1. **Subir el albarán.** En el mismo «Subir facturas» del panel, o en la app → «Subir factura o albarán». La IA reconoce que es un albarán (si se equivoca, se cambia al revisar) y lee proveedor, número, fecha, concepto e importe, si lleva precios. No pide forma de pago. Si el mismo albarán ya estaba subido, avisa y no lo repite.
2. **Mientras tanto.** Los albaranes pendientes están en Facturas Proveedores → pestaña **Albaranes**, agrupados por proveedor, con los días que llevan esperando. La tarjeta **«Albaranes sin factura»** del resumen muestra cuántos hay y su importe; si alguno pasa de **45 días** sin factura, sale en rojo (el proveedor puede haberse olvidado). Al pulsar un albarán se abre su ficha con el documento, para corregir sus datos o añadir una nota. Si la IA no lo leyó con seguridad sale **«Revisar»**: compáralo con el documento y pulsa **«Marcar como revisado»** para quitarlo.
3. **Cuando llega la factura**, se sube como siempre. La IA lee también los números de albarán que cita. Si el proveedor tiene albaranes pendientes, al subirla aparece «📦 … albaranes pendientes» con los que cubre y el botón **«Cruzar»**. También se puede hacer después en la ficha de la factura, en el bloque **Albaranes**:
    - Salen marcados los albaranes que cita la factura. Si la factura no cita números, salen marcados los de fecha anterior a ella. Puedes marcar o desmarcar a mano.
    - Debajo se compara la suma de los albaranes con el total de la factura: **«cuadra»** o **«diferencia …»** (portes, descuentos o un albarán que falta).
    - Si la factura cita un albarán que no se ha subido, lo avisa.
    - «Cruzar» los enlaza: pasan a **Facturado** y se ven en la ficha de la factura. «Soltar» deshace el cruce y el albarán vuelve a pendiente.
- Si se borra una factura, sus albaranes vuelven a quedar pendientes.
- Borrar un albarán: solo Dirección o Contabilidad, y solo si no está cruzado.
- Para que se propongan bien, el albarán y la factura tienen que tener el **mismo proveedor** (o el mismo NIF). Si la IA le puso otro nombre, corrígelo en la ficha del albarán eligiéndolo de la lista.
- De momento la pestaña Albaranes y el bloque de la ficha están en el diseño nuevo del panel. En el diseño clásico se pueden subir albaranes y cruzarlos al subir la factura.

### Configuración de facturas

| Pantalla | Para qué sirve | Quién la usa |
| --- | --- | --- |
| Configuración → Facturas Proveedores | Reparto del gasto de cada proveedor por departamento (y matrícula en vehículos). Solo sirve para el Cierre Mensual, no para la contabilidad | Gerencia |
| Configuración → Cuentas de gasto | Plan de cuentas del grupo 6 y, por proveedor, su cuenta habitual, IVA 0 % y retención | Gerencia y Administración |

Las dos pantallas tienen arriba un **buscador** (por nombre, NIF o cuenta, sin importar las tildes) y **filtros** para no recorrer la lista entera. En Facturas Proveedores: Sin departamento, Repartidos, No suman 100 %, Tipo sin confirmar, y desplegables por departamento y por tipo de gasto. En Cuentas de gasto: Sin cuenta, Con cuenta, Sin NIF, e IVA 0 % o retención; el plan de cuentas tiene su propio buscador y filtros (Activas, Inactivas y Falta en Holded). Cada filtro muestra cuántos hay. Filtrar solo oculta filas: «Guardar configuración» guarda todos los proveedores, también los que no se ven. En Facturas Proveedores cada proveedor es una fila: elige su departamento y, para repartirlo entre varios, pulsa «+ Repartir».

Si un proveedor no tiene cuenta habitual, se elige en cada factura; marcando «usar siempre» queda guardada para las siguientes. **Cuenta de gasto nueva:** se añade en Config. Cuentas de gasto (número de 8 cifras del grupo 6 y nombre) y se guarda. ORUM Central la crea sola en Holded con el mismo número; si en ese momento no pudiera, la crea al aceptar la primera factura que la use. No hace falta crearla a mano en Holded.

## Pagos anuales

Los pagos anuales (seguros, IBI, IAE, tasas y similares) se gestionan siempre en Configuración → Pagos Anuales y **nunca como factura de proveedor**. Si se subiera también su factura, el Cierre Mensual los contaría dos veces.

1. **Alta:** concepto, categoría, importe anual y periodo (mes de inicio y mes de fin; puede pasar de un año a otro, por ejemplo IAE de abril 2026 a marzo 2027). El cierre reparte el importe en doceavas partes entre esos meses.
2. **Verificar:** marca la casilla cuando hayas comprobado importe y periodo contra el recibo; queda apuntado quién y cuándo.
3. **Cambio de cuota a mitad de año:** usa el botón «Cambia desde…». Cierra la partida el mes anterior y crea otra con el importe nuevo, así los meses ya cerrados no cambian. No edites el importe de la partida antigua.

## Cobros de clientes

Los cobros se apuntan en Rentman y su método real se clasifica en Caja; ORUM Central cruza las dos cosas y avisa de lo que no encaja. **Un cobro sin clasificar en Caja no llega a Holded.**

| Pantalla | Qué muestra | Qué revisar |
| --- | --- | --- |
| Control de pagos | Cada factura con cobrado, pendiente, forma de pago real (de Caja) y si cuadra | «No cuadra»: lo cobrado en Caja no coincide con Rentman. «Sin registro»: hay pago en Rentman sin clasificar en Caja |
| Vencidas y morosidad | Facturas vencidas sin cobrar, total vencido y mayor retraso | Reclamar empezando por las de más retraso e importe |
| Extracto de Cliente | Todas las facturas de un cliente con sus cobros por fecha | Para contestar a un cliente o preparar una reclamación |
| Auditoría / Alertas | Facturas pagadas sin registro en Caja, PNC que no cuadran y proyectos pendientes de facturar | Repaso semanal |

- El número de factura o de proyecto abre su ficha en Rentman.
- **PNC** = proyectos no confirmados: cobros sin factura (por ejemplo, abrebotellas) que se registran en Caja.
- **Reglas que no cambian:** las facturas de venta las emiten los comerciales o María; las rectificativas solo María. Una factura de Rentman no se modifica después de volcarla a Holded: si hay que corregirla, se hace con una rectificativa.

## Caja

Caja es la aplicación donde se clasifica cada cobro y se controla el efectivo de Marbella y Monda. Se abre desde Financiero → Caja.

### Quién hace qué en Caja

| Persona | Qué puede hacer |
| --- | --- |
| Sergio | Todo |
| María | Todo, salvo confirmar a Contabilidad el efectivo recibido y ejecutar devoluciones de fianza por transferencia |
| Ana e Isabel | Marcar como «Recibido» el efectivo oficial y los cobros PNC, marcar hechas las devoluciones por transferencia; Caja Diaria en solo lectura |
| Comerciales (Danilo, Lucas) | Registrar cobros PNC, ver efectivo y TPV en Caja Diaria y pedir devoluciones de fianza |

### Clasificar un cobro (Caja Diaria)

1. Pulsa «Cargar cobros» para traer los pagos de Rentman del periodo. Los que aún no tienen método salen como «sin asignar».
2. Asigna a cada cobro su método real: Transferencia, TPV Marbella, TPV Monda, Efectivo Marbella, Efectivo Monda, Factura 0, Rectificativa o una de las variantes de fianza.
3. Un pago partido (por ejemplo, mitad transferencia y mitad TPV) se reparte entre métodos.

- **Factura 0:** la factura que se emitió y estaba mal. **Rectificativa:** la que la corrige. Entre las dos se compensan y no se mueve dinero.
- **Devolución real de dinero:** se apunta con su método real e importe negativo.

### Efectivo y cierres de caja

- Cada caja (Marbella, Monda) muestra su **último cierre** y el **efectivo pendiente de entregar**.
- Cuando el efectivo llega a la oficina, Ana o Isabel lo marcan como «Recibido». Una vez recibido ya no se puede cambiar (salvo Sergio).
- El control del efectivo oficial empezó el 26/10/2026.

### Cobros PNC (sin factura)

1. Quien cobra (comercial o María) lo registra en Caja con «+ Registrar cobro».
2. Ana o Isabel lo marcan como «Recibido» cuando llega el dinero.
3. Solo Sergio puede anular un cobro PNC o retirar los ya confirmados (pasan a «📦 Entregados»).

## Fianzas

La fianza cobrada sale de Rentman (importe, estado y forma de cobro de la fianza). Las devoluciones se piden, se autorizan y se confirman en Caja → Fianzas.

- **Cobro:** todas las fianzas se cobran por transferencia o TPV. Cobrarla en efectivo tiene que estar autorizado por Gerencia.
- **Los comerciales nunca devuelven una fianza directamente:** siempre se pide por Caja.

### Paso a paso de una devolución

1. **Solicitar.** El comercial del evento (o María, o Sergio) busca la fianza en «Fianzas por devolver», indica el importe a devolver, el método de devolución y una nota con el motivo. Solo puede haber una solicitud pendiente por proyecto.
2. **Retener toda la fianza:** se pide igual, con importe 0 € y el motivo obligatorio en la nota.
3. **Autorizar.** María o Sergio revisan la solicitud y la autorizan. Sin autorización no se devuelve ni sale en el email del viernes.
4. **Devolver.**
    - Por **transferencia:** Ana o Isabel, los viernes, hacen la transferencia y la confirman con el número de operación y una nota.
    - En **efectivo o TPV:** la hace María o el comercial.
5. **Cerrar (María).** Cuando la devolución está hecha, María la marca como devuelta en Rentman desde Caja → Fianzas (el botón escribe directamente en Rentman) y envía al cliente el justificante.
6. **Email de los viernes (8:00):** Ana y María reciben el resumen de solicitudes autorizadas pendientes.

### Avisos de la pantalla de fianzas

- **Pide más que la fianza:** revisar el importe con quien lo solicitó.
- **En Rentman ya figura como devuelta:** comprobar si se pagó y, si es así, cerrar la solicitud.
- **En Rentman ya no figura como fianza cobrada:** el proyecto cambió o se borró; consultar antes de devolver.

Una solicitud hecha por error se puede deshacer: queda cancelada y no sale en el siguiente email.

## Material recuperado

Cuando un cliente pierde material, Rentman le cobra un coste «ARTÍCULO NO DEVUELTO». Si después el material aparece:

1. Logística lo marca como recuperado en Rentman y lo confirma en ORUM Central (Material recuperado), indicando proyecto y cantidad.
2. Aparece en la lista **«Cargos por quitar»** de Material recuperado (el número junto al menú avisa).
3. **María (o Sergio) quita ese cargo del proyecto en Rentman.**
4. ORUM Central lo cierra solo al ver que el cargo ha desaparecido o ha bajado.

## Extras del personal

Para Administración, los extras son informativos: se consultan, pero no se aprueban ni se pagan desde aquí. Sirven para saber qué extras tiene cada trabajador y cuánto cuestan en el Cierre Mensual.

1. **Apuntar:** Leo, Jesús Aguilera, Rafa Pérez y Sergio apuntan en Bolsa de horas el trabajador, la fecha, el tipo y el proyecto o una nota. Contabilidad consulta esa pantalla, y ve los importes en Aprobar y pagar extras.
2. **Aprobar o rechazar:** Dirección, en Personal → Aprobar y pagar extras.
3. **Pagar:** lo aprobado se abona en nómina y se marca como pagado.

| Tipo | Importe | Días de descanso |
| --- | --- | --- |
| Hora extra | No se paga: va a la bolsa y se recupera. Solo Sergio la cambia por dinero (8 €/h) | — |
| Domingo, festivo, nocturno, sábado tarde | 50 € | +1 |
| Descanso disfrutado | — | −1 |
| Plus / Descuento | Importe libre | — |

Solo lo aprobado o pagado cuenta como coste. Los precios se cambian indicando desde qué fecha rigen; los meses anteriores no se recalculan.

## Holded: listas que revisar

En Financiero → Holded la parte de ventas se vuelca sola cada día. Las listas con número mayor que cero piden atención:

| Lista | Qué significa | Qué hacer |
| --- | --- | --- |
| Bloqueadas | Factura que no se pudo volcar; el motivo está en la fila | Corregir el dato (normalmente el cliente o su NIF) y pulsar «Reintentar» |
| Cobros pendientes | Cobros de Rentman sin método en Caja | Clasificarlos en Caja |
| Facturas cambiadas en Rentman después de volcarlas | Alguien editó una factura ya contabilizada | Avisar a María: se corrige con una rectificativa |
| Compensaciones descuadradas | Facturas 0 y rectificativas de un cliente que no suman cero | Revisar las parejas en Caja |
| Descuadre de céntimos con Rentman | Diferencia de redondeo del IVA | Comprobar y ajustar en Holded |
| Por aprobar / Pendiente de asignar pago | Facturas de gasto | Aprobar o poner forma de pago |

## Cierre Mensual

Financiero → Cierre Mensual muestra ingresos, gastos y beneficio de cada mes, sin IVA. Haz clic en un mes para ver su desglose: ingresos, gastos, gastos por departamento y personal. Los gastos salen de las facturas de proveedores, los pagos anuales (en doceavas partes), las nóminas y los extras aprobados.

Si una cifra no cuadra, mira primero si falta subir alguna factura o si un pago anual está duplicado como factura.

## Si algo no cuadra

1. **Espera un momento y recarga.** Los cambios de Rentman tardan unos segundos en llegar.
2. **Comprueba en Rentman.** El número de factura o proyecto abre su ficha; si allí está mal, se corrige allí.
3. **Una factura de proveedor no aparece:** comprueba en Facturas Proveedores → «Ver errores» y, si no está, vuelve a subirla.
4. **Apunta una incidencia** (tipo Facturación, Fianza o Sistema) con el número de factura o proyecto y una captura.
