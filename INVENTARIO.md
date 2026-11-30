# INVENTARIO DE CADNEXUS

Documento auto-generado. Cualquier diferencia en un hash significa alteracion o corrupcion.

Ultima actualizacion: 2026-11-30 11:45:51

---

## 1. Runtimes portables (instalados en work\)

| Componente | Version | SHA256 | Fuente oficial |
|---|---|---|---|
| Python embeddable | 3.12.10 amd64 | `4acbed6dd1c744b0376e3b1cf57ce906f9dc9e95e68824584c8099a63025a3c3` | https://www.python.org/ftp/python/3.12.10/python-3.12.10-embed-amd64.zip |
| Node portable | 24.22.3 win-x64 | `86fc4785327db5f5c7558dc6156c543b433c313e813a222e088086222ab4afa6` | https://nodejs.org/dist/v24.22.3/win-x64/node.exe |

Nota: python.org solo publica hash del zip completo, no del python.exe descomprimido.

---

## 2. Binarios grandes (NO en GitHub, ver Release)

| Componente | Tamano | SHA256 | Ubicacion |
|---|---|---|---|
| Modelo Qwen3 1.7B Q4_K_M | 1282439264 B | `d2387ca2dbfee2ffabce7120d3770dadca0b293052bc2f0e138fdc940d9bc7b5` | work\Qwen3-1.7B-Q4_K_M.gguf |
| llama.cpp (llama-server.exe) | ver work\llama | `e4d1844e6149fe7f7de4a939c4adbfcbc58b667347111e475666aa033ebea6d3` | work\llama\ |
| Cherry Studio portable | 299820648 B | `46a49ee01a2138dcf8a4d8666d28cf91c649af3203820ef8ba2abfda3a905bc6` | interfaz\Cherry-Studio-2.2.3-win-x64-portable.exe |

---

## 3. Dependencias Python (interfaz\lib\)

- `annotated-types` == 0.8.0
- `anyio` == 4.16.0
- `attrs` == 26.1.0
- `certifi` == 2026.11.20
- `cffi` == 2.1.1
- `click` == 8.5.1
- `cryptography` == 50.0.2
- `h11` == 0.16.0
- `httpcore` == 1.0.9
- `httpx` == 0.29.0
- `httpx-sse` == 0.4.3
- `idna` == 3.20
- `jsonschema` == 4.26.0
- `jsonschema-specifications` == 2025.9.1
- `mcp` == 1.30.0
- `pycparser` == 3.12
- `pydantic` == 2.14.4
- `pydantic-core` == 2.50.5
- `pydantic-settings` == 2.16.3
- `pyjwt` == 2.15.1
- `python-dotenv` == 1.2.4
- `python-multipart` == 0.0.34
- `pywin32` == 312
- `referencing` == 0.37.0
- `rpds-py` == 2026.9.1
- `sse-starlette` == 3.7.1
- `starlette` == 1.10.0
- `typing-extensions` == 4.16.0
- `typing-inspection` == 0.4.5
- `uvicorn` == 0.54.0

Total: **30 paquetes**. Todos para cp312-win_amd64.

---

## 4. Requisitos del sistema

| Requisito | Version | Obligatorio |
|---|---|---|
| Windows | 10/11 x64 | Si |
| PowerShell | 5.1 (nativo) | Si |
| AutoCAD LT | 2024/2025/2026/2027 | Solo puente LT |
| Internet | - | Solo instalacion |
| RAM | >= 4 GB | Si (IA local) |

---

## 5. Endpoints locales

| Servicio | Puerto | Proceso |
|---|---|---|
| Motor llama.cpp (Qwen3) | 18421 | work\llama\llama-server.exe |
| Chat CAD conversacional | 18422 | interfaz\chat-cad.cjs |
| MCP (stdio) | - | work\python\python.exe interfaz\servidor-cad.py |

---

## 6. Verificacion rapida

```powershell
& work\python\python.exe --version
& work\node\node.exe --version
& work\python\python.exe interfaz\servidor-cad.py --revisiones PD6005
Get-FileHash work\Qwen3-1.7B-Q4_K_M.gguf -Algorithm SHA256
```

---

## 7. Paquete de datos (GitHub Release)

| Archivo | Tamano | SHA256 |
|---|---|---|
| CADNEXUS-datos-v1.0.zip | 1636954173 B | `7caf572f665255b9a8aa52221c2e8cb35a9eb516a3ec9c6021ac610430b00d67` |

