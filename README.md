# CADNEXUS

**Sistema CAD reproducible con inteligencia artificial local.**

Herramientas de CAD, procesamiento de planos, lectura de cajetines,
identificación de conexiones, recorridos de cables, consultas de
documentación técnica e integración con IA local (Qwen3 1.7B).

---

## Qué incluye

| Componente | Descripción |
|---|---|
| **Servidor MCP** | Expone herramientas CAD a Cherry Studio / Claude / cualquier cliente MCP |
| **Servidor conversacional** | API OpenAI-compatible en puerto 18422 |
| **Motor IA local** | llama.cpp con Qwen3 1.7B Q4_K_M, puerto 18421 |
| **Puente AutoCAD LT** | Ejecuta operaciones geométricas vía PowerShell + C# |
| **Cherry Studio portable** | Cliente MCP de escritorio incluido |

---

## Requisitos del sistema

| Requisito | Versión | Obligatorio |
|---|---|---|
| Windows | 10 u 11, x64 | Sí |
| PowerShell | 5.1 (incluido en Windows) | Sí |
| RAM | 4 GB o más | Sí (IA local) |
| AutoCAD LT | 2024, 2025, 2026 o 2027 | Solo para el puente LT |
| Conexión a Internet | — | Solo en la instalación inicial |

**NO necesitas instalar Python ni Node.js.** CADNEXUS usa runtimes portables
propios (Python 3.12.10 embeddable + Node 24.22.3) que el instalador descarga
y coloca en la carpeta work/.

---

## Instalación rápida

### 1. Clonar el repositorio

```powershell
git clone https://github.com/Diegui3o/CADNEXUS.git C:\IA-CAD
cd C:\IA-CAD
```

### 2. Descargar el paquete de datos (Release)

Los binarios grandes (modelo Qwen3, llama.cpp, Cherry Studio, librerías
Python) NO están en el repo por su tamaño. Descárgalos desde la sección
**Releases** de GitHub:

  https://github.com/Diegui3o/CADNEXUS/releases/latest

Descarga el archivo CADNEXUS-datos-v1.0.zip y colócalo en C:\IA-CAD\.

### 3. Ejecutar el instalador

```powershell
cd C:\IA-CAD
.\Instalar-CADNEXUS.ps1
```

El instalador:

1. Descarga Python 3.12.10 embeddable y Node 24.22.3 (portables, verificados por SHA256).
2. Descomprime el paquete de datos (modelo, llama.cpp, Cherry Studio, librerías Python).
3. Genera interfaz\clave-local.txt con 32 caracteres aleatorios.
4. Reescribe interfaz\runtime.json y interfaz\mcp-cherry.json con las rutas absolutas de este PC.
5. Detecta AutoCAD LT (2024-2027) y actualiza autocad_exe.

### 4. Verificar la instalación

```powershell
.\Verificar-CADNEXUS.ps1
```

Debe mostrar TODO OK y las 3 líneas de revisión de PD6005.

---

## Uso diario

### Arrancar el motor de IA

```powershell
interfaz\iniciar-motor.ps1
```

Arranca:

- Motor llama.cpp (Qwen3) en 127.0.0.1:18421
- Servidor conversacional CAD en 127.0.0.1:18422

### Abrir Cherry Studio

```powershell
.\interfaz\Cherry-Studio-2.2.3-win-x64-portable.exe
```

Cherry Studio leerá automáticamente interfaz\mcp-cherry.json y expondrá
las herramientas CAD.

### Puente AutoCAD LT

```powershell
cd Proyecto-Puente-LT
.\Iniciar.cmd
```

Ver Proyecto-Puente-LT\PASOS.txt para instrucciones detalladas.

---

## Estructura del proyecto

```
CADNEXUS/
├── interfaz/               # Servidores MCP y conversacional
│   ├── servidor-cad.py     # Servidor MCP (stdio)
│   ├── chat-cad.cjs        # Servidor HTTP OpenAI-compatible
│   ├── iniciar-motor.ps1   # Arranca llama.cpp + chat-cad
│   ├── runtime.json        # Configuración de runtimes y AutoCAD
│   ├── mcp-cherry.json     # Configuración MCP para Cherry Studio
│   └── lib/                # Dependencias Python (33 paquetes cp312)
├── work/                   # Runtimes portables + modelo (NO en Git)
│   ├── python/             # Python 3.12.10 embeddable
│   ├── node/               # Node 24.22.3 portable
│   ├── llama/              # llama.cpp runtime completo
│   └── Qwen3-1.7B-Q4_K_M.gguf
├── PROEYCTOS/              # Planos DWG (18 archivos)
├── Proyecto-Puente-LT/     # Puente AutoCAD LT (LSP + C# + PS)
├── outputs/                # Resultados de pruebas
├── memoria/                # Memoria de conversaciones
├── requirements.txt        # Dependencias Python congeladas (33 paquetes)
├── INVENTARIO.md           # Hashes SHA256 + versiones exactas
├── Instalar-CADNEXUS.ps1   # Instalador automático
├── Verificar-CADNEXUS.ps1  # Verificación post-instalación
└── README.md               # Este archivo
```

---

## Herramientas MCP disponibles

| Herramienta | Descripción |
|---|---|
| seguir_trazo(plano, entidad) | Sigue un cable con su identificador. Devuelve equipo y contactos |
| consultar_revisiones_cajetin(plano) | Consulta revisiones en cajetines |
| buscar_planos(palabras) | Busca planos por palabras clave |
| revisar_modulo(modulo) | Revisa siglas y canales de módulos TRZ |
| solicitar_correccion_siglas(modulo) | Solicita aprobación humana para corregir siglas |

---

## Solución de problemas

### El motor de IA no arranca

- Verifica que work\llama\llama-server.exe existe.
- Verifica que work\Qwen3-1.7B-Q4_K_M.gguf existe (1.28 GB).
- Revisa interfaz\motor.log para errores.

### Cherry Studio no encuentra las herramientas CAD

- Verifica que interfaz\mcp-cherry.json tiene la ruta correcta a work\python\python.exe.
- Ejecuta work\python\python.exe interfaz\servidor-cad.py --revisiones PD6005 manualmente.

### AutoCAD LT no se abre desde el puente

- Edita interfaz\runtime.json y ajusta autocad_exe a tu ruta real.
- O define la variable de entorno CADNEXUS_ACAD_EXE antes de lanzar Iniciar.cmd.

### Faltan dependencias Python

```powershell
work\python\python.exe -m pip install -r requirements.txt
```

---

## Reproducibilidad verificable

Todos los binarios grandes y runtimes tienen hash SHA256 documentado en
INVENTARIO.md. Para verificar:

```powershell
Get-FileHash work\Qwen3-1.7B-Q4_K_M.gguf -Algorithm SHA256
# Comparar con el valor en INVENTARIO.md
```

Si todos los hashes coinciden, tu copia es bit-a-bit idéntica al original.

---

## Licencia y autoría

Proyecto personal de Diego (Diegui3o). Uso interno / educativo.

