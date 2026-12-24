# Visibilidad de Proyectos
La autorización del módulo se conserva como primer requisito. Las políticas RLS son la fuente de verdad.
- Proyectos: general (usuarios autorizados al módulo), sucursales seleccionadas (todas las autorizaciones de `user_branches`, no solo la sucursal principal del perfil), privado (creador/propietario, miembros, admin y JDV).
- Tareas: todo el proyecto, responsables (también creador, propietario del proyecto, admin y JDV).
- Grupos del checklist: toda la tarea o solo responsables del grupo más responsables de administración (creador de la tarea, propietario/creador del proyecto, admin/JDV).
- Los registros anteriores conservan su visibilidad anterior hasta que se configuren explícitamente. No se migran asignaciones históricas ni se conceden nuevos permisos de módulo. Los roles generales conservan sus acciones actuales dentro de los registros visibles; no se crean roles personalizados de gestión por participante.
- La ruta de plan de acción del vendedor conserva su autorización individual; los pasos de checklist restringidos no se presentan en ese plan.
- Los permisos de rol/sucursal del perfil no se pueden modificar directamente por el propio usuario no administrador. Los flujos de administración existentes (RPC/servicio) no se sustituyen.
- El workspace se lee y guarda por RPC; sus grupos privados no se exponen mediante consultas REST directas. Un guardado de un usuario con vista parcial conserva los grupos ocultos. La vista parcial refresca cada 30 segundos si no hay edición pendiente.
- Los grupos del sistema actual son grupos internos de checklist, no contenedores de tareas del proyecto.

## Publicación y pruebas
Aplicar las migraciones `20261224_project_visibility.sql` y `20261224_project_visibility_authorized_branches.sql` en ese orden antes de desplegar el frontend, verificar su registro y comprobar los casos con usuarios reales de prueba. Las pruebas automatizadas utilizan PostgreSQL en memoria con un esquema mínimo que representa las relaciones y políticas (no son una copia integral de producción). Para ejecutar sin añadir dependencias de runtime al proyecto:
```sh
TMP_TEST=$(mktemp -d)
npm install --prefix "$TMP_TEST" --no-save @electric-sql/pglite
PGLITE_TEST_MODULE="$TMP_TEST/node_modules/@electric-sql/pglite/dist/index.js" node scripts/test-project-visibility.mjs
```
Verificar visualmente creación y edición, sucursales, filtros, Kanban, checklist, Mi plan y accesos con distintas cuentas. Mantener las reglas de bloqueo vigentes.
## Reversión
No restaurar indiscriminadamente las políticas anteriores ni eliminar las configuraciones de privacidad: podría exponer proyectos/grupos restringidos. La migración es transaccional; ante un fallo previo al commit se revierte automáticamente. Si surge un problema tras publicación, preparar corrección hacia adelante. Una reversión total a políticas antiguas requiere identificar las configuraciones privadas y autorización explícita (implica reabrir acceso); conservar los datos y tomar copia de esquema/configuraciones antes de esa operación.
