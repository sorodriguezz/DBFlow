# Firma

Hay dos firmas distintas, y solo la primera es imprescindible.

| Firma | Para qué | Estado |
| --- | --- | --- |
| De las actualizaciones | La app solo instala una versión nueva si la firmó quien la publica | Clave creada y puesta en GitHub |
| De Apple y de Microsoft | Que el sistema no avise al instalar | Sin certificados: hay que comprarlos a nombre del titular |

## La clave de las actualizaciones

La mitad pública está en `src-tauri/tauri.conf.json`. La privada está en `~/.tauri/dbflow.key`, fuera del proyecto y sin contraseña.

- **Guarda una copia en un lugar seguro.** Si se pierde, las apps ya instaladas no aceptarán ninguna versión nueva y habrá que instalarla a mano.
- **No la subas al repositorio.** Quien la tenga puede publicar versiones que la app aceptaría.

GitHub ya la tiene como secreto. Si alguna vez hay que volver a ponerla:

```
gh secret set TAURI_SIGNING_PRIVATE_KEY < ~/.tauri/dbflow.key
```

## Apple y Microsoft

Sin certificados los paquetes se crean igual, pero el sistema avisa al abrirlos.

| Sistema | Sin certificado | Qué hace falta |
| --- | --- | --- |
| macOS | Hay que autorizar la app en Ajustes del Sistema › Privacidad y seguridad | Certificado *Developer ID Application* y notarización |
| Windows | SmartScreen avisa de editor desconocido | Certificado de firma de código |

En macOS el llavero reconoce a la app por su firma, y sin certificado cada versión nueva es otra app: pediría la contraseña del Mac en cada actualización. Para evitarlo, DBFlow guarda y lee las contraseñas con `/usr/bin/security`, el programa de Apple para el llavero, que es siempre el mismo (`src-tauri/src/keychain.rs`). Siguen cifradas y cerradas con la sesión, pero macOS no avisa si las lee otro programa del mismo usuario. Tampoco avisan Windows ni Linux.

Cuando las versiones se firmen con *Developer ID*, conviene volver a un elemento que solo pueda leer la app.

### En GitHub

Con estos secretos, **Empaquetar** firma si se marca la opción **firmar**. Para que también se firmen las versiones publicadas, crea la variable `FIRMAR` con el valor `true`.

| Sistema | Secretos |
| --- | --- |
| macOS | `APPLE_CERTIFICATE` (el `.p12` en base64), `APPLE_CERTIFICATE_PASSWORD`, `APPLE_SIGNING_IDENTITY`, `APPLE_ID`, `APPLE_PASSWORD` (contraseña de aplicación), `APPLE_TEAM_ID` |
| Windows | `WINDOWS_CERTIFICATE` (el `.pfx` en base64), `WINDOWS_CERTIFICATE_PASSWORD` |

### Comprobar

```
codesign --verify --deep --strict --verbose=2 DBFlow.app    # macOS
spctl --assess --type execute --verbose DBFlow.app
xcrun stapler validate DBFlow.app
Get-AuthenticodeSignature .\DBFlow_*-setup.exe              # Windows
```
