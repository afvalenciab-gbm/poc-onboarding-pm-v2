Vamos a crear una carpeta dentro de docs, que puede ser spec o task. Y vamos a crear ahi los documentos separados por aplicación para definir lo que serian las tareas que vamos a ir implementando.

Con base al siguiente documento divide esto en bloques de tareas, para implementar, revisar y continuar con la siguiente tarea.

Vamos a empezar por la aplicación de GBM4A (aplicación del asesor)

1. Necesitamos una vista que simule el login de un asesor en GBM4A, este login sera hard code en la base de datos (no vamos a crear nuevos usuarios), siempe se inicia con el mismo (simular un nombre, un correo de @gbm.com.mx y un password)

2. Luego de que el asesor inicie sesesion, debe entrar a una vista general, Donde se muestra unos cards el resumen de sus tickets (Tickets abiertos, Ticket cerrdados, y ticket que tiene de su lado por atender. Cada ticket debe tener un responsable o asignado que va cambiando segun la etapa). Cuando se crea el ticket esta a nombre del asesor, cuando se completa a nombre del area de legal, y cuando legal aprueba el dictamen pasa al area de PLD y luego al aere onboarding (mesa de tramite). Tambien en esta vista puede ver la lista de solicitudes que ese asesor a creado (el ticket debe tener tambien el campo de asesor creador y area asiganda. en el asesore creador siempre es el asesor que inicio elticket y en area asignada puede ser el mismo o legal, pld, onboarding aunque de cada area igual debe ser exisitir un reesponsable, entonces aca igual puede ser dos cambpos area y responsable de esa area). un buscador por RFC, y ordenado por fecha de actualización del ticket. y debe tener un botón de Nueva solicitud (nuevo ticket).

Acá en un paso inicial como no sabemos que campos tiene el ticket, puede ser la estructura inicial de la vista, sin consumo de endpoitns ni mostrar datos aun.

3. El Asesor hace click en click en [Nueva solicitud], se debe mostrar un primer formulario, donde vamos a solicitar una primera información basica para crear el ticket.

- Se crea un uuid local para identificar ese ticket, para poder guardar la información borrador en lo que se completa la información.
- RFC de la persona moral.
- Tipo de cliente: opciones (PM Mexicana, PM Extranjera, Fideicomiso)
- Producto: opciones (CIB, FX, Previsión social)
- Subtipo de cliente: opciones (Sociedad mercantil, Fondo de ahorro, fondo de pensiones, caja de ahorro)
- correo principal de la persona moral (un correo del cliente) que apertura la solicitud

Los campos de tipo de cliente, producto, subtipo de cliente (funcionan a modo de perfilador de cliente, para dependiendo de esos campos se detemrina los documentos a pedir al cliente, la matriz real no la tenemos entonces vamos a dejar como hard code que solo funcione para PM Mexicana, CIB (contrato de intermediación bursatil), Sociedad mercantil). La idea seria que en el formulario se muestren todas las opciones pero solo este elegible las mencionadas, las demas esten deshabilitadas.

4. Con ese primer formulario, la idea es que ya se cree la solicitud en estado de (En captura). Al darle continuar la idea es que se haga una primera consulta de información a NIVA utilizando el servicio de (12. NIVA_Consulta_Empresa_RFC_RPC_Mexico(Andres).md) para extraer la información y documentos del RPC.

Luego de extraer la información de NIVA, mostrar la siguiente información:

- Información general
  - Id de NIVA
  - Razon social (legal_name)
  - name (Name without the entity type)
  - RFC
  - Tipo de sociedad
  - Industria
  - Pais de constitución
  - Fecha de consitución
  - Domicilio fiscal
  - Lista previous_legal_names
  - bloque de (registration_details, donde esta el folio mercantil)
- Accionistas
  - Nombre, curp, participación.
- Representantes legales
  - Nombre, curp, title, poder (solo representantes activos)
- Documentos corporativos obtenidos del registo (RPC)
  - Acta constitutiva
  - Asamblea general ordinaria
  - Poder general

Si si regresa la información, guarda la información.

5. Mostrar la información extraida, en caso de no contar con esos datos (es decir si no regresa nada nada), no mostrar los campos y mostrar el formulario para crear una solicitud/submision, si regresa información pero parcial, mostrar los campos que si tienen datos, y los demas no. En caso de no regresar nada, debemos solicitar la información basica para poder crear una submision (9. Create new submission.md). Si de la información extraida en el paso 4, podemos conseguir los siguentes datos bien, si no solicitarlos con el formulario:

## Datos para una submission

- country_code enum<string> (mx), siempre dato hard code en background.
- tax_id_number (rfc)
- legal_name (razon social)
- trade_name (nombre comercial) -> este seria el name que viene del lookup rfc
- external_id (uuid local)
- applicant (first name, last name, email): datos del asesor, se toman datos en background del perfil del asesor que inicio sesion.

6. Si en el paso 4, se logro extraer la información suficiente, al darle continuiar, se debe crear en background la solicitud, si faltan datos para poder crear solicitud, en la misma pantalla del paso 4, mostrar los inputs para los datos faltantes. La solicitud (Submision de NIVA) se debe crear tomando como referencia el documeto (9. Create new submission.md) y utilizar para el body, la información ya cargada o solicitada segun la descripción del paso 5.

7. Luego de creada la solicitud debemos crear una vista para la carga de documentos, si en el paso 4 de la extracción de NIVA, regreso los documentos (acta constitutiva, actas de asamblea, poderes notariales) no es necesario pedirlos, y solicitar los documentos faltantes, a continuación detallo la lista de documentos que se deben pedir:

- Acta constitutiva (RPC)
- Acta de asamblea (RPC)
- Poderes notariales (RPC)
- CSF
- Estado de cuenta bancario
- Comprobante de domicilio
- INE de propietario(s) real(es) y/o apoderado(s): (como aca pueden ser varios, tener un boton de nuevo INE, para habilitar la opción de cargar un nuevo documento) (para cada ine debe ser un input para front, back) Para la carga de documentos de NIVA este soporta un array de files, entonces cuando se carguen los dos lados enviarlo con el sides both en la misma carga (7. Upload document.md).

8. En la carga de cada documento, para la carga de cada documento se debe tomar como referencia el documento (7. Upload document.md). Se debe enviar el id que es Submission ID. y en body params se debe enviar los datos correspopndientes a cada documento:
   country_code (siempre mx), sides (indicando que lado es front, back), document_subtype (acta_constitutiva, acta_asamblea, poderes, csf, ine, utility_bill or bank_statement, bank_statement) y tambien el document_type y el file o files[] correspondientemente.

9. Como respuesta de la carga de documentos segun la doc de (7. Upload document.md), la respuesta de subir un documento es data extraida del documento, por lo tanto esta información se debe guardar.

10. Al darle continuar al pa vista de carga de documentos, se debe avanzar a la siguiente vista la cual tendra un resumen de la información cargada sin repetir datos. Mostrar la información general que regreso la consulta del RFC del paso 4, y por cada documento de los cargados igual mostrar un acordeon con el nombre del archivo, que al expandirlo, se muestre los datos y el archivo dispnible para descargar. Para obtener el reusmen de toda la submision/solicitud tomar en cuenta el endpoint (10. Get submission.md). Pero aca algo importante si la información general se obtuvo de al consulta dle RFC de NIVA, tomarla de la información guardada, y para la información de los documentos tomarla de la información guardada que se obtuvo en el upload document. En caso que de la consulta del RFC no se haya obtenido nada entonces tomar la información del (10. Get submission.md).

11. Luego de mostrar esta información, la idea es mostrar un check de confirmación que acepta que la información presentada es veridica y actualizada. Y un botón para continuar. Al darle continuar la idea es cambiar el estatus a procesando o validando, mientra se corre el servicio de (17. Run business verification.md) y reenviar a la vista del asesor donde esta la tabla de sus solicitudes. La idea es que ese estatus cambie dependiendo de la respuesta de ese proceso de verification y que el webhook identifique el evento de submission.status_updated para cambiar el estatus de ese ticket. Para esto utilizar el webhook implementado en la solución de poc niva del archivo (14. Implementacion-niva (niva-poc).md) Si necesitas detalle de implementación sobre este webhook tomarlo del proyecto (/Users/gmac-afvalenciab/workspace/gbm/forks/niva-poc)

12. Estando en la vista de asesores, se debe consultar el servicio de checks, para ver la respuesta de NIVA, tomar como referencia el doc (4. Get submission checks.md), Esta información se puede mostrar al inicio como un estado de la solicitud, con el estatus visible y un acordean para desplegar el detalle de los checks (o un modal, aca sugerirme la mejor opción). Los check como tal son informativos, pero no bloquean el continuar con una solicitud, es decisión de cada area que debe aprobar o rechazar.

13. En esa vista de detalle del ticket mostrar la información, pero no permitir edición. Solo mostrar los bloques de información de la misma manera que se muestra la confirmación de los pasos en el ulitmo paso de la creación del ticket (paso 10.), para ir a al vista de edición tendra un botón interno que diga continuar solicitud. y te mandaria al mismo flujo de creación dle ticket, pero con los datos cargados.

14. Por ahora no vamos a implementar esta funcionalidad (pero vamos a dejar la interfaz para implementarlo luego), dentro del detalle de un ticket a la derecha en un card la idea es tener el bloque de aprobaciones y comentarios, esto dividido en aprobaciones y comentarios de las 3 areas principales legal, pld, Onboarding. Esto en un tab, y en otro tab el historial cronologico por el que el ticket paso. Entonces cada area de legal, pld, Onboarding va a tener el estado pendiente (aun no se envia), en revisión (pendiente (significa que esta del lado de esa area), aprobado o rechazado). El ticket igual tendra un badge general que indique de que area esta el ticket.

Notas:

- De toda la información de /docs solamente tomar como referencia los datos de mexico.
- Por ahora solo vamos a implementar el flujo de GBM4A, pero el formulario de creación del ticket debe funcionar para un cliente desde sphere, solamente que cuando el asesor complete el paso 3, de crear la solicitud inicial puede copiar un enlace que seria un enalce de sphere, para que el cliente llene la solicitud el mismo empezando en el paso 4 (donde se muestra la información ya captura del rfc del rpc o la opción de cargar lso documentos), entonces considerar esto para el diseño, que esa parte dle formulario el cliente la puede continuar en la aplicación de sphere.
- Tomar como referencia las pantallas y el flujo creado en el proyecto "/Users/gmac-afvalenciab/workspace/sandbox/poc-onboarding-pm" pero con los componen te de starman
- Tomar como referencia la siguiente vista (docs/spec/1_gbm4a_view.png)
