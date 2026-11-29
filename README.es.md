# Hilva Desktop

Software de código abierto para gestionar inventario, variantes, stock, ventas minoristas y mayoristas, caja, reportes, respaldos y equipos de comercios desde Windows.

[English](README.md) · [Instalación](docs/setup.md) · [Base de datos](supabase/README.md) · [Arquitectura](docs/architecture.md) · [Seguridad](SECURITY.md)

## Estado

Versión de desarrollo basada en 0.2.1 (build 3). Incluye el host C# adaptado, el frontend y los scripts SQL. Una compilación anterior superó las pruebas nativas DPAPI y WebView2; el usuario probó el inicio de sesión y la interfaz corregida con un Supabase independiente. Las 15 migraciones y las pruebas SQL de permisos, aislamiento y ventas pasaron en ese entorno.

Esta revisión incorpora colas de ventas por cuenta, negocio y servidor, persistencia previa al envío y pruebas automatizadas. Falta repetir las pruebas integrales de esta revisión en Windows antes de distribuir binarios o usarla con datos reales.

## Instalación rápida

Desde la raíz, con Node.js 22, .NET SDK 8, .NET Framework 4.8 y WebView2 Runtime:

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\build.ps1
Start-Process '.\src\desktop\bin\Release\net48\Hilva.exe'
```

El modo local está disponible sin configurar Supabase. Para la nube, usá un proyecto propio y una clave publicable. Leé las [notas de actualización y recuperación](docs/setup.md) antes de reemplazar una instalación anterior.

## Licencia

El código original se ofrece bajo [AGPL-3.0-only](LICENSE). Los componentes externos conservan sus respectivas licencias y avisos. El paquete usa fuentes del sistema por defecto.
