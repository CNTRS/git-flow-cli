# `gitflow` CLI — Documentation & Architecture Design

> **A CLI tool for branch strategy management built for humans and AI agents.**

`gitflow` es un CLI ligero, determinista y semántico diseñado para abstraer la gestión de ramas en Git mediante múltiples estrategias (*Trunk-Based*, *Gitflow*, *Oneflow*, etc.). Su objetivo principal es ofrecer una interfaz interactiva de alta calidad (TUI) para desarrolladores humanos y una API no interactiva y estructurada (JSON) para sesiones de desarrollo agéntico con IA.

---

## 📄 Tabla de Contenidos

1. [Filosofía y Misión](#1-filosof%C3%ADa-y-misi%C3%B3n)
2. [Ecosistema de Convenciones y Naming](#2-ecosistema-de-convenciones-y-naming)
3. [Manejo de Conflictos: El Patrón Continue/Abort](#3-manejo-de-conflictos-el-patr%C3%B3n-continueabort)
4. [Estrategias de Ramas (Soportadas y Radar)](#4-estrategias-de-ramas-soportadas-y-radar)
5. [Arquitectura del Sistema (Clean Architecture)](#5-arquitectura-del-sistema-clean-architecture)
6. [Estructura del Proyecto y Stack Tecnológico](#6-estructura-del-proyecto-y-stack-tecnol%C3%B3gico)
7. [API del CLI y Mapeo de Comandos](#7-api-del-cli-y-mapeo-de-comandos)
8. [Integración con Agentes IA](#8-integraci%C3%B3n-con-agentes-ia)

---

## 1. Filosofía y Misión

El desarrollo asistido por IA requiere que los agentes puedan interactuar con el control de versiones de forma predecible sin quedarse bloqueados en prompts interactivos ni romper las reglas de git del equipo.

* **Human & Agent Dual UX:**
* **Modo Humano:** Invocación interactiva mediante TUI rica (`@clack/prompts`).
* **Modo Agente:** Invocación no interactiva mediante flags (`--json`, `--yes`), garantizando salidas en JSON parseables con *exit codes* estándar.


* **Abstracción Semántica:** Reemplaza secuencias de comandos de Git propensas a errores por intenciones explícitas (ej. `gitflow feature finish`).
* **Cero efectos secundarios impredecibles:** Ante errores o conflictos, el CLI guarda su estado de forma atómica y permite reanudar el flujo sin dejar el repositorio en un estado inconsistente.

---

## 2. Ecosistema de Convenciones y Naming

| Elemento | Convención | Descripción |
| --- | --- | --- |
| **Comando CLI** | `gitflow` | Nombre del ejecutable local para máxima ergonomía en la terminal. |
| **Repositorio** | `git-flow-cli` | Nombre del repositorio de código en GitHub/GitLab. |
| **Config. de Proyecto** | `.gitflow` | Archivo JSON/RC en la raíz del proyecto para definir la estrategia activa y los prefijos. |
| **Estado Interno** | `.git/flow-state` | Archivo plano temporal para persistir flujos interrumpidos por conflictos de merge/rebase. |

### Ejemplo de Archivo de Configuración (`.gitflow`):

```json
{
  "strategy": "trunk",
  "mainBranch": "main",
  "developBranch": "dev",
  "prefix": {
    "feature": "feature/",
    "hotfix": "hotfix/",
    "release": "release/"
  }
}

```

---

## 3. Manejo de Conflictos: El Patrón `continue`/`abort`

Cuando una operación de fusión o rebase genera conflictos, **el CLI no revierte la operación automáticamente ni la da por terminada**, delegando la resolución en el entorno (IDE o Agente IA) y permitiendo continuar el flujo metodológico.

```
 [gitflow feature finish]
            │
            ▼
   ¿Hay conflictos de Merge?
            │
            ├── NO ──► Finaliza el flujo con éxito (Exit Code: 0)
            │
            └── SÍ ──► 1. Guarda estado temporal en .git/flow-state
                       2. Sale con Exit Code 2 e informa de los archivos en conflicto
                       3. Deja el repositorio en estado "MERGING"
                                    │
                                    ▼
                     El Usuario o la IA resuelve los conflictos
                     en los archivos y hace "git add ."
                                    │
                                    ▼
                    [gitflow continue]   o   [gitflow abort]

```

### Estructura de `.git/flow-state`:

```json
{
  "pendingAction": "FEATURE_FINISH",
  "strategy": "gitflow",
  "branch": "feature/auth-jwt",
  "targetBranch": "develop",
  "remainingSteps": [
    "MERGE_TO_DEVELOP",
    "DELETE_LOCAL_BRANCH"
  ]
}

```

---

## 4. Estrategias de Ramas (Soportadas y Radar)

El motor utiliza el patrón **Strategy** para definir cómo se comportan las ramas según el modelo activo.

### A. Soportadas Inicialmente (Fase 1)

1. **Trunk-Based:** Desarrollo en ramas cortas (`feature/*`) que nacen y mueren directamente en `main`.
2. **Gitflow:** Dos ramas duraderas (`main` y `develop`) con ramas secundarias de `feature`, `release` y `hotfix`.
3. **Oneflow:** Alternativa simplificada a Gitflow con una única rama duradera (`main`) y ramas de soporte efímeras.

### B. Radar de Futuras Iteraciones

* **GitHub Flow:** Integración directa en `main` mediante Pull Requests.
* **GitLab Flow:** Flujo guiado por versiones o vinculación a entornos de despliegue.
* **Environment Branching (ENV):** Las ramas representan entornos físicos (`dev`, `staging`, `prod`). Incluirá el subcomando `gitflow promote`.

---

## 5. Arquitectura del Sistema (Clean Architecture)

El proyecto está diseñado bajo principios de Clean Architecture / Arquitectura Hexagonal para aislar la lógica del negocio de los comandos de Git subyacentes.

```
┌─────────────────────────────────────────────────────────┐
│                      INTERFACE LAYER                    │
│   ┌───────────────────────────┐ ┌────────────────────┐   │
│   │   Interactive TUI (Clack) │ │   CLI Flags/Args   │   │
│   └─────────────┬─────────────┘ └─────────┬──────────┘   │
└─────────────────┼─────────────────────────┼─────────────┘
                  │                         │
┌─────────────────▼─────────────────────────▼─────────────┐
│                      APPLICATION LAYER                  │
│   ┌─────────────────────────────────────────────────┐   │
│   │  Use Cases (StartFeature, FinishHotfix, etc.)   │   │
│   └─────────────┬───────────────────────────┬───────┘   │
└─────────────────┼───────────────────────────┼───────────┘
                  │                           │
┌─────────────────▼───────────────────────────▼───────────┐
│                       DOMAIN LAYER                      │
│   ┌──────────────────────────┐ ┌────────────────────┐   │
│   │  GitStrategy Engine      │ │ Config / State     │   │
│   └──────────────────────────┘ └────────────────────┘   │
└─────────────────▲───────────────────────────▲───────────┘
                  │                           │
┌─────────────────┴───────────────────────────┴───────────┐
│                    INFRASTRUCTURE LAYER                 │
│   ┌──────────────────────────┐ ┌────────────────────┐   │
│   │   GitAdapter (execa)     │ │ ConfigRepo (FS)    │   │
│   └──────────────────────────┘ └────────────────────┘   │
└─────────────────────────────────────────────────────────┘

```

---

## 6. Estructura del Proyecto y Stack Tecnológico

### Stack Tecnológico (2026 Ready)

* **Runtime / Lenguaje:** Node.js + TypeScript.
* **Bundler:** `tsdown` (Basado en Rolldown/Oxc para compilación ultra-rápida y tipos `.d.ts`).
* **Linter & Formatter:** `biome`.
* **Testing Framework:** `vitest` (TDD-friendly).
* **CLI Engine:** `commander` (parsing de flags/args) + `@clack/prompts` (TUI).
* **Git Operations:** `execa` (ejecución asíncrona de comandos de sistema).

### Estructura de Archivos:

```text
git-flow-cli/
├── src/
│   ├── domain/                         # Modelos e Interfaces del Dominio
│   │   ├── config.model.ts
│   │   ├── flow-state.model.ts
│   │   └── strategy/
│   │       ├── git-strategy.interface.ts
│   │       ├── trunk.strategy.ts
│   │       ├── gitflow.strategy.ts
│   │       └── oneflow.strategy.ts
│   │
│   ├── application/                    # Casos de Uso
│   │   ├── init.use-case.ts
│   │   ├── start-work.use-case.ts
│   │   ├── finish-work.use-case.ts
│   │   ├── continue.use-case.ts
│   │   └── abort.use-case.ts
│   │
│   ├── infrastructure/                 # Adaptadores de Entrada/Salida
│   │   ├── git/
│   │   │   ├── git.adapter.ts
│   │   │   └── git.interface.ts
│   │   └── config/
│   │       ├── config.repository.ts
│   │       └── state.repository.ts
│   │
│   └── ui/                             # Capa de Presentación
│       ├── cli.ts                      # Parser principal
│       ├── formatters/                 # Output JSON / Text
│       └── prompts/                    # TUI de Clack
│
├── tests/
│   ├── unit/
│   └── integration/
├── .gitignore
├── .gitflow
├── biome.json
├── package.json
├── tsdown.config.ts
└── README.md

```

---

## 7. API del CLI y Mapeo de Comandos

### Comandos Generales

| Comando | Descripción | Flags Destacados |
| --- | --- | --- |
| `gitflow init` | Inicializa o cambia la configuración `.gitflow` | `--strategy <type>`, `--json` |
| `gitflow status` | Devuelve el estado actual, estrategia activa y acción sugerida | `--json` |
| `gitflow continue` | Reanuda un flujo interrumpido tras resolver conflictos | `--json` |
| `gitflow abort` | Cancela una operación con conflictos y vuelve al estado previo | `--json` |

### Gestión de Tareas (`feature`, `hotfix`, `release`)

```bash
# Iniciar una nueva tarea (Interactivo o Agéntico)
gitflow feature start [name] [--no-interactive] [--json]
gitflow hotfix start [version] [--no-interactive] [--json]

# Finalizar la tarea activa
gitflow feature finish [--json]
gitflow hotfix finish [--json]

```

### Respuestas JSON para Agentes de IA (`--json`)

#### Respuesta con éxito:

```json
{
  "status": "SUCCESS",
  "exitCode": 0,
  "action": "FEATURE_FINISH",
  "currentBranch": "main",
  "message": "Successfully merged feature/auth-jwt into main and deleted local branch."
}

```

#### Respuesta con conflicto de Merge:

```json
{
  "status": "CONFLICT",
  "exitCode": 2,
  "pendingStateFile": ".git/flow-state",
  "conflictedFiles": [
    "src/auth.ts",
    "package.json"
  ],
  "message": "Merge conflicts detected. Resolve conflicts, stage files, and run 'gitflow continue'.",
  "recommendedAction": "gitflow continue"
}

```

---

## 8. Integración con Agentes IA

El CLI está diseñado para ser utilizado tanto por humanos como por agentes de IA. Para maximizar la usabilidad agéntica minimizando el consumo de tokens, se definen tres mecanismos complementarios que cubren distintos perfiles de descubrimiento y ejecución.

| Capa | Mecanismo | Descubrimiento | Tokens | Universal |
| --- | --- | --- | --- | --- |
| 1 | `AI.md` | Lectura única al iniciar la sesión | ~2-3 llamadas | ✅ |
| 2 | `--describe` | Llamada dinámica al API | 1 llamada | ✅ |
| 3 | Agent Skill (`SKILL.md`) | Progressive disclosure nativo | ~100 tokens hasta activación | ✅ |

---

### 8.1 Capa 1 — `AI.md` (Referencia Rápida Universal)

Archivo plano en la raíz del proyecto (`/AI.md`) que cualquier agente IA puede leer en 1-2 llamadas para comprender el uso completo del CLI.

**Propósito:** Ofrecer un punto de entrada único, sin dependencias de herramientas, que describa de forma explícita:

- Lista completa de comandos con sus argumentos y flags.
- Códigos de salida (`exitCode`) y su significado.
- Estructura exacta de cada respuesta JSON (`SUCCESS`, `CONFLICT`, `ERROR`).
- Protocolo de interacción paso a paso para el agente.
- Ejemplos completos de ciclo de vida (`init → start → finish → continue`).

**Formato:** Markdown plano, aproximadamente 80-100 líneas. Sin YAML frontmatter ni estructura compleja. Cualquier agente con acceso de lectura al repositorio puede ingerirlo directamente.

**Convención para el agente:** Leer `AI.md` al inicio de la sesión y seguir estrictamente el protocolo descrito (uso de `--json`, comprobación de `exitCode`, manejo de conflictos).

---

### 8.2 Capa 2 — Flag `--describe` (Descubrimiento Dinámico)

Flag global que serializa el árbol completo de comandos de `commander` a un JSON estructurado, permitiendo al agente descubrir la API en tiempo de ejecución sin depender de documentación estática.

**Comportamiento:**

```
gitflow --describe
```

**Respuesta JSON:**

```json
{
  "tool": "gitflow",
  "version": "0.1.0",
  "description": "CLI tool for branch strategy management",
  "globalFlags": [
    { "name": "json", "type": "boolean", "description": "Output responses as JSON" },
    { "name": "yes", "type": "boolean", "description": "Skip all confirmation prompts" },
    { "name": "describe", "type": "boolean", "description": "Print this API specification" }
  ],
  "commands": [
    {
      "name": "init",
      "description": "Initialize or change the .gitflow configuration",
      "args": [],
      "flags": [
        { "name": "strategy", "type": "string", "values": ["trunk", "gitflow", "oneflow"], "required": true },
        { "name": "json", "type": "boolean" }
      ],
      "exitCodes": {
        "0": { "status": "SUCCESS", "schema": { "type": "object", "properties": { "status": { "const": "SUCCESS" }, "exitCode": { "const": 0 }, "message": { "type": "string" } } } },
        "1": { "status": "ERROR", "schema": { "type": "object", "properties": { "status": { "const": "ERROR" }, "exitCode": { "const": 1 }, "message": { "type": "string" } } } }
      }
    },
    {
      "name": "feature start",
      "description": "Start a new feature branch from the base branch",
      "args": [
        { "name": "name", "required": true, "type": "string" }
      ],
      "flags": [
        { "name": "no-interactive", "type": "boolean", "description": "Skip interactive prompts" },
        { "name": "json", "type": "boolean" }
      ],
      "exitCodes": {
        "0": { "status": "SUCCESS", "schema": { ... } },
        "1": { "status": "ERROR", "schema": { ... } },
        "2": { "status": "CONFLICT", "schema": { ... } }
      }
    }
  ]
}
```

**Propósito:** El agente realiza una única llamada a `--describe` al inicio de la sesión para obtener el esquema completo de la API. Esto permite:

- Descubrir comandos, argumentos y flags sin hardcodear rutas.
- Obtener los JSON Schema de cada respuesta posible (`exitCode`).
- Adaptarse automáticamente a distintas versiones del CLI.

**Convención para el agente:** Si el CLI soporta `--describe`, es el mecanismo preferido sobre la lectura de `AI.md`. En caso de no estar disponible (versión antigua), leer `AI.md` como fallback.

---

### 8.3 Capa 3 — Agent Skill (`skills/gitflow-cli/SKILL.md`)

Skill empaquetado según el estándar abierto [Agent Skills](https://agentskills.io/specification), compatible con Claude Code, OpenAI Codex CLI, Gemini CLI, OpenCode, Cursor, GitHub Copilot, y más de 30 herramientas.

**Ubicación dentro del repositorio:**

```
skills/
└── gitflow-cli/
    ├── SKILL.md               # Metadatos + instrucciones (progressive disclosure)
    └── references/
        └── COMMANDS.md        # Referencia detallada (cargada bajo demanda)
```

**Instalación por parte del usuario:**

```bash
# Copiar el skill al directorio estándar del agente
cp -r skills/gitflow-cli .claude/skills/
# También funciona para Codex CLI, Gemini CLI, etc. (mismo path)
```

**Estructura de `SKILL.md`:**

```markdown
---
name: gitflow-cli
description: >
  Branch strategy management via the gitflow CLI tool. Use when the user asks
  to start or finish a feature, hotfix, or release; initialize a branch strategy;
  or resolve merge conflicts in a structured git flow workflow.
compatibility: Requires git and the gitflow CLI installed globally.
---

# gitflow-cli

## When to use
Activate when the user mentions: starting/finishing a feature, hotfix, or release;
initializing or inspecting branch strategy; resolving merge conflicts; "gitflow" commands.

## Rules
1. Always append `--json` for machine-readable output.
2. Always check `exitCode` before interpreting the response payload.
3. Never call the CLI interactively — pass `--yes` (or `--no-interactive`) to auto-confirm.
4. On `exitCode: 2` (CONFLICT): resolve files, run `git add .`, then call `gitflow continue --json`.
5. On `exitCode: 1` (ERROR): read `.message` and either correct the invocation or abort.

## Available commands
### gitflow init
...
```

**Progressive Disclosure:**

1. **Frontmatter** (~100 tokens): El agente carga `name` y `description` al inicio. Si la tarea del usuario no coincide, nunca lee el cuerpo.
2. **Instrucciones** (~500 tokens): El cuerpo completo de `SKILL.md` se carga solo cuando el agente activa el skill.
3. **Recursos** (`references/COMMANDS.md`): Se cargan solo si el agente necesita detalles adicionales de un comando específico.

---

### 8.4 Protocolo de Interacción Recomendado para Agentes

| Paso | Acción | Comando | ExitCode Esperado |
| --- | --- | --- | --- |
| 1 | Descubrir API | `gitflow --describe` | 0 |
| 2 | Verificar estado del repo | `gitflow status --json` | 0 |
| 3 | Inicializar estrategia | `gitflow init --strategy trunk --json` | 0 |
| 4 | Iniciar tarea | `gitflow feature start auth-jwt --json` | 0 |
| 5 | Finalizar tarea | `gitflow feature finish --json` | 0 ó 2 |
| 6 | Si conflicto → resolver | `git add <file>` + `gitflow continue --json` | 0 |
| 7 | Si error irrecuperable → abortar | `gitflow abort --json` | 0 |

**Regla de oro:** Todo comando debe incluir `--json`. Si el agente omite esta flag, el CLI podría entrar en modo interactivo (TUI) y bloquear al agente.

---

### 8.5 Compatibilidad con Estándares Abiertos

| Estándar | Relación |
| --- | --- |
| [Agent Skills Specification](https://agentskills.io/specification) | Define el formato `SKILL.md` de la Capa 3. |
| [CLI Agent Spec](https://cli-agent-spec.github.io/) | Define las prácticas generales para CLIs agénticos (exit codes, output estructurado, manejo de conflictos). Este proyecto sigue sus recomendaciones. |

---

### 8.6 Mapa de Implementación

| Entregable | Archivo | Estado |
| --- | --- | --- |
| Referencia rápida universal | `AI.md` | 📝 Pendiente |
| Flag de descubrimiento dinámico | `gitflow --describe` (en `cli.ts`) | 📝 Pendiente |
| Agent Skill estándar | `skills/gitflow-cli/SKILL.md` | 📝 Pendiente |
| Referencia detallada del skill | `skills/gitflow-cli/references/COMMANDS.md` | 📝 Pendiente |
