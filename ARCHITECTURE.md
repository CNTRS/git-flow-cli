# `gfc` (`git-flow-cli`) — Documentation & Architecture Design

> **A CLI tool for branch strategy management built for humans and AI agents.**

`gfc` es un CLI ligero, determinista y semántico diseñado para abstraer la gestión de ramas en Git mediante múltiples estrategias (_Trunk-Based_, _Gitflow_, _Oneflow_, etc.). Su objetivo principal es ofrecer una interfaz interactiva de alta calidad (TUI) para desarrolladores humanos y una API no interactiva y estructurada (JSON) para sesiones de desarrollo agéntico con IA.

---

## 📄 Tabla de Contenidos

1. [Filosofía y Misión](#1-filosofía-y-misión)
2. [Ecosistema de Convenciones y Naming](#2-ecosistema-de-convenciones-y-naming)
3. [Manejo de Conflictos: El Patrón `continue`/`abort`](#3-manejo-de-conflictos-el-patrón-continueabort)
4. [Estrategias de Ramas y Motor de Pasos](#4-estrategias-de-ramas-y-motor-de-pasos)
5. [Arquitectura del Sistema (Clean Architecture)](#5-arquitectura-del-sistema-clean-architecture)
6. [Estructura del Proyecto y Stack Tecnológico](#6-estructura-del-proyecto-y-stack-tecnológico)
7. [API del CLI y Contrato JSON](#7-api-del-cli-y-contrato-json)
8. [Integración con Agentes IA](#8-integración-con-agentes-ia)
9. [Plan de Implementación (Fases 0 a 6)](#9-plan-de-implementación-fases-0-a-6)
10. [Roadmap y Siguientes Iteraciones](#10-roadmap-y-siguientes-iteraciones)

---

## 1. Filosofía y Misión

El desarrollo asistido por IA requiere que los agentes puedan interactuar con el control de versiones de forma predecible sin quedarse bloqueados en prompts interactivos ni romper las reglas de Git del equipo.

- **Human & Agent Dual UX:**
  - **Modo Humano:** Invocación interactiva mediante TUI rica (`@clack/prompts`) cuando se ejecuta en una TTY sin flags de automatización.
  - **Modo No Interactivo / Agente:** Se activa explícitamente con `--yes` (`-y`) o `--json`, y **automáticamente** cuando no hay TTY (`!process.stdin.isTTY || !process.stdout.isTTY`) o `CI=true`. En este modo nunca se abren prompts interactivos: se aceptan confirmaciones/defaults cuando existen y se falla con `exitCode: 1` (`MISSING_REQUIRED_ARGUMENT`) si falta un dato obligatorio sin default.
- **Abstracción Semántica:** Reemplaza secuencias de comandos de Git propensas a errores por intenciones explícitas (ej. `gfc feature finish`).
- **Local-First y Cero Efectos Secundarios Impredecibles:**
  - El CLI opera localmente por defecto (no hace `fetch`, `pull` ni `push` automáticos), evitando fallos de red/credenciales o envíos no revisados.
  - Ante conflictos, persiste su estado de forma atómica y permite reanudar (`gfc continue`) o revertir completamente la operación (`gfc abort`) sin dejar el repositorio en un estado inconsistente.
- **Separación estricta `stdout` / `stderr`:** Con `--json`, `stdout` emite **exclusivamente** el objeto JSON final válido. Cualquier traza o diagnóstico (`--verbose`, warnings) se escribe en `stderr`.

---

## 2. Ecosistema de Convenciones y Naming

| Elemento                  | Convención     | Resolución / Descripción                                                                                                                                                                                                                                  |
| ------------------------- | -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Comando CLI**           | `gfc`          | Nombre corto del ejecutable, agnóstico a la estrategia configurada.                                                                                                                                                                                       |
| **Repositorio / Paquete** | `git-flow-cli` | Nombre del repositorio de código y paquete base (expone `"bin": { "gfc": "./dist/cli.js" }`).                                                                                                                                                             |
| **Config. de Proyecto**   | `.gfc.json`    | Archivo JSON en la raíz del working tree, resuelto mediante `git rev-parse --show-toplevel`.                                                                                                                                                              |
| **Estado Interno**        | `gfc-state`    | Archivo JSON temporal resuelto mediante `git rev-parse --git-path gfc-state` (compatible con repos normales, `git worktree`, submódulos y ejecución desde subdirectorios). Escrito de forma atómica (archivo temporal en el mismo directorio + `rename`). |
| **Agent Skill**           | `skills/gfc/`  | Skill estándar empaquetado para agentes IA.                                                                                                                                                                                                               |

### Schema de Configuración (`.gfc.json`)

El archivo `.gfc.json` se valida con **Zod** mediante una **unión discriminada por `strategy`**, garantizando que cada estrategia solo admita los campos que tienen sentido para ella.

| Campo                  | `trunk`      | `gitflow`   | `oneflow`    | Descripción / Default                                                                                             |
| ---------------------- | ------------ | ----------- | ------------ | ----------------------------------------------------------------------------------------------------------------- |
| `version`              | Obligatorio  | Obligatorio | Obligatorio  | Versión del esquema (`1`). Permite migraciones futuras.                                                           |
| `strategy`             | `"trunk"`    | `"gitflow"` | `"oneflow"`  | Discriminador de la estrategia activa.                                                                            |
| `mainBranch`           | Obligatorio  | Obligatorio | Obligatorio  | Rama principal (default `"main"`).                                                                                |
| `developBranch`        | ❌ No aplica | Obligatorio | ❌ No aplica | Rama de integración continua (default `"develop"`).                                                               |
| `prefixes.feature`     | Opcional     | Opcional    | Opcional     | Prefijo para ramas feature (default `"feature/"`).                                                                |
| `prefixes.hotfix`      | Opcional     | Opcional    | Opcional     | Prefijo para ramas hotfix (default `"hotfix/"`).                                                                  |
| `prefixes.release`     | ❌ No aplica | Opcional    | Opcional     | Prefijo para ramas release (default `"release/"`).                                                                |
| `versionTagPrefix`     | ❌ No aplica | Opcional    | Opcional     | Prefijo para tags de versión en `release`/`hotfix` (default `"v"`).                                               |
| `deleteBranchOnFinish` | Opcional     | Opcional    | Opcional     | Si se borra la rama local tras finalizar (default `true`; sobreescribible con `--keep`).                          |
| `squashOnFinish`       | Opcional     | Opcional    | Opcional     | Si `finish` integra mediante squash en 1 commit lineal por defecto (default `false`; override con `--no-squash`). |

#### Ejemplos de `.gfc.json` por estrategia

**Trunk-Based:**

```json
{
  "version": 1,
  "strategy": "trunk",
  "mainBranch": "main",
  "prefixes": {
    "feature": "feature/",
    "hotfix": "hotfix/"
  },
  "deleteBranchOnFinish": true,
  "squashOnFinish": false
}
```

**Gitflow:**

```json
{
  "version": 1,
  "strategy": "gitflow",
  "mainBranch": "main",
  "developBranch": "develop",
  "prefixes": {
    "feature": "feature/",
    "hotfix": "hotfix/",
    "release": "release/"
  },
  "versionTagPrefix": "v",
  "deleteBranchOnFinish": true,
  "squashOnFinish": false
}
```

**Oneflow:**

```json
{
  "version": 1,
  "strategy": "oneflow",
  "mainBranch": "main",
  "prefixes": {
    "feature": "feature/",
    "hotfix": "hotfix/",
    "release": "release/"
  },
  "versionTagPrefix": "v",
  "deleteBranchOnFinish": true,
  "squashOnFinish": false
}
```

---

## 3. Manejo de Conflictos: El Patrón `continue`/`abort`

Cuando una operación de integración genera conflictos, **el CLI no revierte la operación automáticamente ni la da por terminada**, delegando la resolución en el entorno (IDE o Agente IA) y permitiendo continuar o abortar limpiamente el flujo completo.

```text
 [gfc feature finish]
           │
           ▼
   ¿Working tree limpio? ── NO ──► Exit Code 1 (DIRTY_WORKING_TREE)
           │ SÍ
           ▼
   Guarda snapshots (SHAs previos) y ejecuta pasos del Step Runner
           │
           ▼
   ¿Hay conflictos de Merge?
           │
           ├── NO ──► Completa todos los pasos y elimina estado (Exit Code: 0)
           │
           └── SÍ ──► 1. Guarda estado atómicamente vía `git rev-parse --git-path gfc-state`
                      2. Sale con Exit Code 2 e informa de los archivos en conflicto
                      3. Deja el repositorio en estado "MERGING"
                                    │
                                    ▼
                     El Usuario o la IA resuelve los conflictos
                     en los archivos y hace `git add <files>`
                                    │
                                    ▼
                    [gfc continue]   o   [gfc abort]
```

### Estructura de `gfc-state`

Pensada desde el inicio para flujos multi-paso (como `release finish` o `hotfix finish` en Gitflow, donde puede haber conflictos tanto en el 1.º merge a `main` como en el 2.º back-merge a `develop`) y rollback íntegro:

```json
{
  "version": 1,
  "pendingAction": "HOTFIX_FINISH",
  "strategy": "gitflow",
  "workBranch": "hotfix/1.2.1",
  "originalBranch": "hotfix/1.2.1",
  "operation": "MERGE",
  "pauseReason": "CONFLICT",
  "tagName": "v1.2.1",
  "snapshots": {
    "main": "a1b2c3d4e5f6...",
    "develop": "f6e5d4c3b2a1..."
  },
  "completedSteps": [
    { "type": "MERGE", "targetBranch": "main" },
    { "type": "CREATE_TAG", "tagName": "v1.2.1" }
  ],
  "remainingSteps": [
    { "type": "MERGE", "targetBranch": "develop" },
    { "type": "DELETE_LOCAL_BRANCH", "branch": "hotfix/1.2.1" }
  ]
}
```

_(El campo `operation` soporta `"MERGE"` y `"SQUASH"` —con `commitMessage` opcional persistido para conservar `-m` o el mensaje por defecto tras conflictos—, y queda preparado para `"REBASE"` en futuras iteraciones. El campo opcional `pauseReason` distingue pausas por conflicto (`"CONFLICT"`, comportamiento por defecto si falta) de fallos inesperados post-mutación (`"ERROR"`), permitiendo reintentar desde `remainingSteps[0]` con `gfc continue` o revertir con `gfc abort` sin emitir falsos `STALE_FLOW_STATE`. Antes de borrar la rama local en `DELETE_LOCAL_BRANCH`, `StepRunner` verifica ancestría (`git merge-base --is-ancestor`) contra todas las ramas destino integradas en flujos `MERGE` y ejecuta `git branch -D`, evitando fallos cuando un upstream de tracking local-first queda por detrás.)_

### Semántica de `gfc abort` (Rollback Completo)

Para garantizar consistencia total incluso en flujos multi-paso o integraciones con `--squash`:

1. Si hay un merge en curso (`MERGE_HEAD`), ejecuta `git merge --abort`; si hay un squash en conflicto (`SQUASH_MSG`), ejecuta `git reset --merge`.
2. Restaura todas las ramas modificadas a sus SHAs originales guardados en `snapshots`.
3. Elimina el tag local `tagName` si figura en `completedSteps`.
4. Vuelve a `originalBranch` y elimina `gfc-state`.

### Reconciliación con Operaciones Manuales en Git

- **`gfc continue` con conflictos pendientes:** Verifica `git diff --name-only --diff-filter=U`. Si aún quedan archivos sin resolver, no commitea y devuelve de nuevo `exitCode: 2` (`CONFLICT`) con la lista actualizada.
- **`gfc continue` tras `git commit` manual:** Si el usuario ya resolvió y commiteó el merge a mano (`MERGE_HEAD` ya no existe), `continue` lo detecta, marca ese paso como completado y continúa con el resto de `remainingSteps`.
- **Estado huérfano (`staleFlow`):** Si el usuario ejecutó `git merge --abort` manualmente dejando `gfc-state` en disco, `gfc status` lo detecta (`staleFlow: true`) y sugiere `gfc abort` para limpiar el estado.

---

## 4. Estrategias de Ramas y Motor de Pasos

El motor combina el patrón **Strategy** con un **Step Runner declarativo** (`FlowStep[]`). Las estrategias no ejecutan comandos de Git directamente: validan el contexto y devuelven un plan ordenado de pasos (`MERGE`, `CREATE_TAG`, `DELETE_LOCAL_BRANCH`). Los casos de uso (`FinishWorkUseCase`, `ContinueUseCase`, `AbortUseCase`) ejecutan, reanudan o revierten esos pasos de forma genérica.

### Matriz de Estrategias Soportadas (Fase 1)

_Todas las operaciones son local-first, usan `git merge --no-ff` por defecto y requieren un working tree limpio._
_`finish` actúa **únicamente sobre la rama actual**; si la rama actual no corresponde al tipo solicitado (ej. ejecutar `gfc release finish` estando en `feature/auth`), devuelve `exitCode: 1` (`BRANCH_TYPE_MISMATCH`)._

| Estrategia      | Tipo      | Nace desde                                | `finish` integra en (orden de pasos)                                    | Crea tag                    |
| --------------- | --------- | ----------------------------------------- | ----------------------------------------------------------------------- | --------------------------- |
| **Trunk-Based** | `feature` | `main`                                    | `MERGE(main)` → `DELETE_LOCAL_BRANCH`                                   | No                          |
| **Trunk-Based** | `hotfix`  | `main`                                    | `MERGE(main)` → `DELETE_LOCAL_BRANCH`                                   | No                          |
| **Trunk-Based** | `release` | ❌ No soportado (`UNSUPPORTED_WORK_TYPE`) | —                                                                       | —                           |
| **Gitflow**     | `feature` | `develop`                                 | `MERGE(develop)` → `DELETE_LOCAL_BRANCH`                                | No                          |
| **Gitflow**     | `release` | `develop`                                 | `MERGE(main)` → `CREATE_TAG` → `MERGE(develop)` → `DELETE_LOCAL_BRANCH` | Sí (`<tagPrefix><version>`) |
| **Gitflow**     | `hotfix`  | `main`                                    | `MERGE(main)` → `CREATE_TAG` → `MERGE(develop)` → `DELETE_LOCAL_BRANCH` | Sí (`<tagPrefix><version>`) |
| **Oneflow**     | `feature` | `main`                                    | `MERGE(main)` → `DELETE_LOCAL_BRANCH`                                   | No                          |
| **Oneflow**     | `release` | `main`                                    | `MERGE(main)` → `CREATE_TAG` → `DELETE_LOCAL_BRANCH`                    | Sí (`<tagPrefix><version>`) |
| **Oneflow**     | `hotfix`  | `main`                                    | `MERGE(main)` → `CREATE_TAG` → `DELETE_LOCAL_BRANCH`                    | Sí (`<tagPrefix><version>`) |

_(Nota: el paso `DELETE_LOCAL_BRANCH` se omite si `deleteBranchOnFinish: false` en `.gfc.json` o si se pasa el flag `--keep`)._

---

## 5. Arquitectura del Sistema (Clean Architecture)

El proyecto sigue Clean Architecture / Arquitectura Hexagonal con inversión de dependencias estricta: `domain/` y `application/` definen los puertos y nunca importan nada de `infrastructure/` ni `ui/`.

```text
┌──────────────────────────────────────────────────────────┐
│                     INTERFACE LAYER                      │
│   ┌───────────────────────────┐ ┌────────────────────┐   │
│   │   Interactive TUI (Clack) │ │ CLI Flags & Schema │   │
│   └─────────────┬─────────────┘ └─────────┬──────────┘   │
└─────────────────┼─────────────────────────┼──────────────┘
                  │                         │
┌─────────────────▼─────────────────────────▼──────────────┐
│                    APPLICATION LAYER                     │
│   ┌───────────────────────────┐ ┌────────────────────┐   │
│   │ Use Cases + Step Runner   │ │ Ports (Interfaces) │   │
│   └─────────────┬─────────────┘ └─────────▲──────────┘   │
└─────────────────┼─────────────────────────┼──────────────┘
                  │                         │
┌─────────────────▼─────────────┐           │
│         DOMAIN LAYER          │           │
│   ┌───────────────────────┐   │           │
│   │ Strategies + Models   │   │           │
│   │ + ErrorCode Catalog   │   │           │
│   └───────────────────────┘   │           │
└───────────────────────────────┘           │
                                            │
┌───────────────────────────────────────────┴──────────────┐
│                   INFRASTRUCTURE LAYER                   │
│   ┌───────────────────────────┐ ┌────────────────────┐   │
│   │    GitAdapter (execa)     │ │ Config/State Repos │   │
│   └───────────────────────────┘ └────────────────────┘   │
└──────────────────────────────────────────────────────────┘
```

### Seguridad y Robustez en `GitAdapter`

- Invocación de `execa('git', [...args])` siempre con argumentos en array (nunca `shell: true`) y separador `--` antes de nombres de ramas o rutas.
- Validación previa de nombres de rama con `git check-ref-format --branch`.
- Cero addons nativos C++ en dependencias para garantizar portabilidad total y compatibilidad futura con compilación a binario standalone.

---

## 6. Estructura del Proyecto y Stack Tecnológico

### Stack Tecnológico

- **Runtime / Package Manager:** Node.js `>= 24` (compatibilidad de distribución en `npm`, ESM `"type": "module"`) + `Bun` (gestor de paquetes, runner y compilación) + TypeScript.
- **Bundler & Binarios Nativos:** `bun build --target node` (bundle ESM en `dist/cli.js` con dependencias externas para `npm`) y `bun build --compile --bytecode --format esm` (ejecutables nativos standalone en `bin/gfc`).
- **Validación y Esquemas:** `zod` (v4, con `z.toJSONSchema()` nativo para generar `--describe` desde la misma fuente de verdad).
- **Linter & Formatter:** `oxlint` + `oxfmt` (ecosistema Oxc).
- **Testing Framework:** `bun test` (suites segmentadas `unit`, `integration`, `e2e` y `contract`, ejecutando `node dist/cli.js` para validar compatibilidad real con Node.js).
- **CLI Engine:** `commander` + `@clack/prompts`.
- **Git Operations:** `execa`.

### Estructura de Archivos

```text
git-flow-cli/
├── src/
│   ├── domain/                         # Modelos, Schemas Zod, Errores y Estrategias
│   │   ├── config.model.ts             # Unión discriminada Zod para .gfc.json
│   │   ├── flow-state.model.ts         # Schema Zod de gfc-state y FlowStep
│   │   ├── errors.ts                   # Catálogo cerrado de errorCode y AppError
│   │   └── strategy/
│   │       ├── git-strategy.interface.ts
│   │       ├── strategy.factory.ts
│   │       ├── trunk.strategy.ts
│   │       ├── gitflow.strategy.ts
│   │       └── oneflow.strategy.ts
│   │
│   ├── application/                    # Casos de Uso, Step Runner y Puertos
│   │   ├── ports/
│   │   │   ├── git.port.ts
│   │   │   ├── config.repository.port.ts
│   │   │   └── state.repository.port.ts
│   │   ├── step-runner.ts
│   │   ├── init.use-case.ts
│   │   ├── status.use-case.ts
│   │   ├── start-work.use-case.ts
│   │   ├── finish-work.use-case.ts
│   │   ├── continue.use-case.ts
│   │   └── abort.use-case.ts
│   │
│   ├── infrastructure/                 # Adaptadores de Entrada/Salida
│   │   ├── git/
│   │   │   └── git.adapter.ts
│   │   └── config/
│   │       ├── config.repository.ts
│   │       └── state.repository.ts
│   │
│   └── ui/                             # Capa de Presentación y Contrato CLI
│       ├── cli.ts                      # Parser principal (commander) + --describe
│       ├── command-registry.ts         # Fuente única de verdad de comandos y schemas
│       ├── formatters/
│       │   ├── json.formatter.ts
│       │   └── text.formatter.ts
│       └── prompts/                    # Flujos TUI con @clack/prompts
│
├── skills/
│   └── gfc/
│       ├── SKILL.md
│       └── references/
│           └── COMMANDS.md
├── tests/
│   ├── unit/
│   ├── integration/
│   └── contract/
├── AI.md
├── .gitignore
├── .oxfmtrc.json
├── .oxlintrc.json
├── bun.lock
├── package.json
├── tsconfig.json
├── tsconfig.build.json
└── README.md
```

---

## 7. API del CLI y Contrato JSON

### Flags Globales

| Flag         | Alias | Descripción                                                                                                |
| ------------ | ----- | ---------------------------------------------------------------------------------------------------------- |
| `--json`     | —     | Salida estrictamente en JSON por `stdout`. Implica modo no interactivo.                                    |
| `--yes`      | `-y`  | Modo no interactivo: acepta confirmaciones y valores por defecto; falla si falta un argumento obligatorio. |
| `--describe` | —     | Imprime el esquema JSON completo de la API del CLI y sale con código `0`.                                  |

### Comandos Generales

| Comando        | Descripción                                                                                            | Flags Específicos                                                                                              | Exit Codes    |
| -------------- | ------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------- | ------------- |
| `gfc init`     | Inicializa o actualiza `.gfc.json`                                                                     | `--strategy <trunk\|gitflow\|oneflow>`, `--main <branch>`, `--develop <branch>`, `--keep-branches`, `--squash` | `0`, `1`      |
| `gfc status`   | Devuelve estrategia activa, rama actual, estado del working tree, flujo pendiente y acción recomendada | —                                                                                                              | `0`, `1`      |
| `gfc sync`     | Sincroniza la rama de trabajo activa con su rama origen estratégica (local-first por defecto)          | `--pull`, `--pull-source`                                                                                      | `0`, `1`, `2` |
| `gfc continue` | Reanuda un flujo interrumpido tras resolver conflictos                                                 | —                                                                                                              | `0`, `1`, `2` |
| `gfc abort`    | Cancela un flujo interrumpido y revierte ramas/tags mediante `snapshots`                               | —                                                                                                              | `0`, `1`      |

### Gestión de Tareas (`feature`, `hotfix`, `release`)

```bash
# Iniciar una nueva rama de trabajo
gfc feature start <name> [--json] [-y]
gfc hotfix start <version> [--json] [-y]
gfc release start <version> [--json] [-y]

# Finalizar la rama de trabajo actual (debe coincidir con el tipo indicado)
gfc feature finish [--keep] [--squash | --no-squash] [-m <message>] [--json] [-y]
gfc hotfix finish [--keep] [--squash | --no-squash] [-m <message>] [--json] [-y]
gfc release finish [--keep] [--squash | --no-squash] [-m <message>] [--json] [-y]
```

- `start` solo devuelve `exitCode` `0` (`SUCCESS`) o `1` (`ERROR`). Nunca produce `2` (`CONFLICT`).
- `finish` y `continue` pueden devolver `0` (`SUCCESS`), `1` (`ERROR`) o `2` (`CONFLICT`).

### Catálogo de `errorCode` (`exitCode: 1`)

| `errorCode`                 | Cuándo ocurre                                                                                          |
| --------------------------- | ------------------------------------------------------------------------------------------------------ |
| `NOT_A_GIT_REPO`            | El directorio actual no pertenece a un repositorio Git.                                                |
| `NOT_INITIALIZED`           | No existe `.gfc.json` en la raíz del repositorio.                                                      |
| `INVALID_CONFIG`            | `.gfc.json` no cumple el schema Zod de la estrategia.                                                  |
| `DIRTY_WORKING_TREE`        | Existen cambios tracked sin commitear antes de `start`/`finish`.                                       |
| `FLOW_IN_PROGRESS`          | Se intenta iniciar o finalizar una rama habiendo un `gfc-state` pendiente.                             |
| `NO_FLOW_IN_PROGRESS`       | Se invoca `continue` o `abort` sin ningún flujo activo.                                                |
| `STALE_FLOW_STATE`          | Existe `gfc-state` pero Git no está en conflicto ni completó el paso (ej. `git merge --abort` manual). |
| `BRANCH_ALREADY_EXISTS`     | La rama que se intenta crear ya existe.                                                                |
| `BRANCH_NOT_FOUND`          | La rama base o destino configurada no existe en el repo.                                               |
| `BRANCH_TYPE_MISMATCH`      | La rama actual no coincide con el tipo del comando `finish` ejecutado.                                 |
| `UNSUPPORTED_WORK_TYPE`     | La estrategia activa no soporta ese tipo de trabajo (ej. `release` en `trunk`).                        |
| `INVALID_BRANCH_NAME`       | El nombre no pasa `git check-ref-format --branch`.                                                     |
| `MISSING_REQUIRED_ARGUMENT` | Falta un argumento o flag obligatorio en modo no interactivo.                                          |
| `GIT_COMMAND_FAILED`        | Error inesperado al ejecutar un subcomando de Git.                                                     |

### Ejemplos de Respuestas JSON (`--json`)

#### `gfc init --strategy gitflow --json` (`exitCode: 0`)

```json
{
  "status": "SUCCESS",
  "exitCode": 0,
  "action": "INIT",
  "configPath": ".gfc.json",
  "strategy": "gitflow",
  "message": "Initialized .gfc.json with strategy 'gitflow'."
}
```

#### `gfc status --json` (`exitCode: 0`)

```json
{
  "status": "SUCCESS",
  "exitCode": 0,
  "action": "STATUS",
  "initialized": true,
  "strategy": "gitflow",
  "currentBranch": "feature/auth-jwt",
  "workType": "feature",
  "isDirty": false,
  "pendingFlow": null,
  "staleFlow": false,
  "recommendedAction": "gfc feature finish --json"
}
```

#### `gfc feature start auth-jwt --json` (`exitCode: 0`)

```json
{
  "status": "SUCCESS",
  "exitCode": 0,
  "action": "FEATURE_START",
  "strategy": "trunk",
  "baseBranch": "main",
  "currentBranch": "feature/auth-jwt",
  "message": "Created and switched to branch 'feature/auth-jwt' from 'main'."
}
```

#### `gfc sync --json` (`exitCode: 0`)

```json
{
  "status": "SUCCESS",
  "exitCode": 0,
  "action": "SYNC",
  "strategy": "gitflow",
  "workType": "release",
  "sourceBranch": "main",
  "currentBranch": "release/1.2.0",
  "pulledCurrentBranch": false,
  "pulledSourceBranch": false,
  "upToDate": false,
  "message": "Synced 'release/1.2.0' with changes from 'main'."
}
```

#### `gfc feature finish --json` (`exitCode: 0`)

```json
{
  "status": "SUCCESS",
  "exitCode": 0,
  "action": "FEATURE_FINISH",
  "currentBranch": "main",
  "deletedBranch": "feature/auth-jwt",
  "message": "Merged 'feature/auth-jwt' into 'main' and deleted local branch."
}
```

#### Conflicto en `finish` o `continue` (`exitCode: 2`)

```json
{
  "status": "CONFLICT",
  "exitCode": 2,
  "action": "HOTFIX_FINISH",
  "pendingStateFile": ".git/gfc-state",
  "conflictedFiles": ["src/auth.ts", "package.json"],
  "completedSteps": ["MERGE:main", "CREATE_TAG:v1.2.1"],
  "remainingSteps": ["MERGE:develop", "DELETE_LOCAL_BRANCH:hotfix/1.2.1"],
  "message": "Merge conflicts detected while merging into 'develop'. Resolve conflicts, stage files, and run 'gfc continue --json'.",
  "recommendedAction": "gfc continue --json"
}
```

#### `gfc abort --json` (`exitCode: 0`)

```json
{
  "status": "SUCCESS",
  "exitCode": 0,
  "action": "ABORT",
  "abortedAction": "HOTFIX_FINISH",
  "currentBranch": "hotfix/1.2.1",
  "restoredBranches": ["main", "develop"],
  "removedTag": "v1.2.1",
  "message": "Aborted 'HOTFIX_FINISH' and restored repository to its previous state."
}
```

#### Respuesta de Error (`exitCode: 1`)

```json
{
  "status": "ERROR",
  "exitCode": 1,
  "errorCode": "BRANCH_TYPE_MISMATCH",
  "message": "Current branch 'feature/auth-jwt' is not a 'release' branch.",
  "recommendedAction": "gfc feature finish --json"
}
```

---

## 8. Integración con Agentes IA

Para maximizar la usabilidad agéntica minimizando el consumo de tokens y evitando _drift_ entre documentación y código, los tres mecanismos de descubrimiento se alimentan o validan contra la misma definición declarativa (`src/ui/command-registry.ts` + Zod).

| Capa | Mecanismo                           | Descubrimiento                      | Tokens                       | Universal |
| ---- | ----------------------------------- | ----------------------------------- | ---------------------------- | --------- |
| 1    | `AI.md`                             | Lectura única al iniciar la sesión  | ~2-3 llamadas                | ✅        |
| 2    | `--describe`                        | Llamada dinámica al API (preferido) | 1 llamada                    | ✅        |
| 3    | Agent Skill (`skills/gfc/SKILL.md`) | Progressive disclosure nativo       | ~100 tokens hasta activación | ✅        |

### 8.1 Capa 1 — `AI.md` (Referencia Rápida Universal)

Archivo plano en la raíz del proyecto (`/AI.md`, ~80-100 líneas, Markdown sin frontmatter) con comandos, `exitCode`, catálogo de `errorCode`, protocolo paso a paso y ejemplos de ciclo de vida.

### 8.2 Capa 2 — Flag `--describe` (Descubrimiento Dinámico)

Flag global que serializa `command-registry.ts` y los JSON Schemas derivados de Zod (`z.toJSONSchema()`) describiendo el **contrato no interactivo (agéntico)**:

```bash
gfc --describe
```

```json
{
  "tool": "gfc",
  "version": "0.1.0",
  "description": "CLI tool for branch strategy management",
  "globalFlags": [
    {
      "name": "json",
      "type": "boolean",
      "description": "Output responses as JSON (implies non-interactive)"
    },
    {
      "name": "yes",
      "alias": "y",
      "type": "boolean",
      "description": "Skip confirmation prompts and use defaults"
    },
    {
      "name": "describe",
      "type": "boolean",
      "description": "Print this API specification"
    }
  ],
  "commands": [
    {
      "name": "init",
      "description": "Initialize or update the .gfc.json configuration",
      "args": [],
      "flags": [
        {
          "name": "strategy",
          "type": "string",
          "values": ["trunk", "gitflow", "oneflow"],
          "required": true
        }
      ],
      "exitCodes": {
        "0": { "status": "SUCCESS", "schema": { "...": "generated from Zod" } },
        "1": { "status": "ERROR", "schema": { "...": "generated from Zod" } }
      }
    },
    {
      "name": "feature start",
      "description": "Start a new feature branch from the strategy base branch",
      "args": [{ "name": "name", "required": true, "type": "string" }],
      "flags": [],
      "exitCodes": {
        "0": { "status": "SUCCESS", "schema": { "...": "generated from Zod" } },
        "1": { "status": "ERROR", "schema": { "...": "generated from Zod" } }
      }
    },
    {
      "name": "feature finish",
      "description": "Finish the current feature branch according to the active strategy",
      "args": [],
      "flags": [
        {
          "name": "keep",
          "type": "boolean",
          "description": "Keep local branch after merging"
        }
      ],
      "exitCodes": {
        "0": { "status": "SUCCESS", "schema": { "...": "generated from Zod" } },
        "1": { "status": "ERROR", "schema": { "...": "generated from Zod" } },
        "2": { "status": "CONFLICT", "schema": { "...": "generated from Zod" } }
      }
    }
  ]
}
```

### 8.3 Capa 3 — Agent Skill (`skills/gfc/SKILL.md`)

Skill empaquetado según el estándar abierto [Agent Skills](https://agentskills.io/specification):

```text
skills/
└── gfc/
    ├── SKILL.md               # Metadatos + reglas (~100 tokens frontmatter, ~500 cuerpo)
    └── references/
        └── COMMANDS.md        # Referencia detallada bajo demanda
```

### 8.4 Protocolo de Interacción Recomendado para Agentes

| Paso | Acción                                           | Comando                                  | ExitCode Esperado |
| ---- | ------------------------------------------------ | ---------------------------------------- | ----------------- |
| 1    | Descubrir API                                    | `gfc --describe`                         | `0`               |
| 2    | Verificar estado del repo                        | `gfc status --json`                      | `0`               |
| 3    | Inicializar estrategia (si `initialized: false`) | `gfc init --strategy trunk --json`       | `0`               |
| 4    | Iniciar tarea                                    | `gfc feature start auth-jwt --json`      | `0`               |
| 5    | Finalizar tarea                                  | `gfc feature finish --json`              | `0` o `2`         |
| 6    | Si conflicto → resolver y continuar              | `git add <file>` + `gfc continue --json` | `0` o `2`         |
| 7    | Si error irrecuperable → abortar                 | `gfc abort --json`                       | `0`               |

### 8.5 Compatibilidad con Estándares Abiertos

| Estándar                                                           | Relación                                                                                                  |
| ------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------- |
| [Agent Skills Specification](https://agentskills.io/specification) | Define el formato de `skills/gfc/SKILL.md`.                                                               |
| [CLI Agent Spec](https://cli-agent-spec.github.io/)                | Define las prácticas generales para CLIs agénticos (exit codes, JSON estructurado, manejo de conflictos). |

---

## 9. Plan de Implementación (Fases 0 a 6)

| Fase                                         | Objetivo                                                                         | Entregables Clave                                                                                                                                                                                                             | Criterio de Cierre                                                                                           |
| -------------------------------------------- | -------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| **Fase 0 — Scaffolding**                     | Base del proyecto lista para TDD y build reproducible.                           | `package.json` (`pnpm`, Node `>= 24`, `"bin": { "gfc": "./dist/cli.js" }`), `tsconfig.json`, `tsdown.config.ts`, `biome.json`, `vitest.config.ts`, entrypoint `gfc --version`.                                                | `pnpm build`, `typecheck`, `lint` y test smoke en verde.                                                     |
| **Fase 1 — Dominio e Infra Git**             | Cimientos tipados, puertos y adaptador seguro contra Git.                        | Schemas Zod (`config.model.ts`, `flow-state.model.ts`), `errors.ts`, puertos en `application/ports/`, `GitAdapter` (`execa` en array + `--`, `rev-parse --show-toplevel` y `--git-path`), repositorios con escritura atómica. | Tests unitarios de schemas + tests de integración con repos Git temporales (incluyendo `git worktree`).      |
| **Fase 2 — MVP + Step Runner (Trunk-Based)** | Pipeline vertical completo con motor multi-paso y protocolo JSON.                | `GitStrategy`, `TrunkStrategy`, `StrategyFactory`, `StepRunner`, casos de uso (`init`, `status`, `start`, `finish`, `continue`, `abort`), `cli.ts`, formatters JSON/texto, detección no interactiva.                          | Tests E2E de `init → start → commit → finish`, conflicto real + `continue` y rollback completo con `abort`.  |
| **Fase 3 — Estrategias Completas**           | Añadir `gitflow` y `oneflow` sobre el Step Runner sin refactorizar casos de uso. | `GitflowStrategy`, `OneflowStrategy`, comandos `release start/finish`, gestión/rollback de tags (`versionTagPrefix`) y doble merge (`main` → `develop`).                                                                      | Suite de integración cubriendo conflictos en el 1.º y 2.º merge de Gitflow + `continue` y `abort`.           |
| **Fase 4 — Experiencia Humana (TUI)**        | Pulir la UX interactiva cuando se usa en terminal con TTY.                       | `src/ui/prompts/` con `@clack/prompts` (`init`, inputs faltantes en `start`, confirmaciones), formateador humano claro.                                                                                                       | Tests unitarios interactivo vs no interactivo + verificación manual en TTY.                                  |
| **Fase 5 — Capa Agéntica y Contratos**       | Descubrimiento dinámico, documentación IA y protección contra _drift_.           | `command-registry.ts`, `gfc --describe` (vía `z.toJSONSchema()`), `AI.md`, `skills/gfc/SKILL.md`, `skills/gfc/references/COMMANDS.md`, tests de contrato en `vitest`.                                                         | Test de contrato validando alineación entre `--describe`, `AI.md` y `COMMANDS.md` + simulación agéntica E2E. |
| **Fase 6 — Empaquetado y Distribución npm**  | Dejar el paquete listo para instalación local/global.                            | `README.md`, bundle `dist/cli.js` con shebang `#!/usr/bin/env node`, verificación con `pnpm pack` e instalación global local.                                                                                                 | Ejecución del binario `gfc` instalado globalmente fuera del repo.                                            |

---

## 10. Roadmap y Siguientes Iteraciones

Tras completar las Fases 0–6 y la migración del toolchain a **Bun + Oxc**, las siguientes iteraciones se organizan por orden de prioridad como entregables independientes sin requerir cambios estructurales en la arquitectura:

1. **CI en GitHub Actions**
   - **Valor:** Muy Alto · **Esfuerzo:** Bajo · **Riesgo:** Muy Bajo
   - **Alcance:** Workflow de integración continua ejecutando `typecheck`, `oxlint`, `oxfmt --check`, `build`, `build:bin` y `bun test` en PRs y `main`.
   - **Dependencias:** Ninguna; actúa como red de seguridad para todas las entregas posteriores.

2. **Web Estática con Astro**
   - **Valor:** Alto · **Esfuerzo:** Medio · **Riesgo:** Bajo
   - **Alcance:** Sitio estático en `website/` (aislado del paquete `npm`), con landing dual (Human TUI vs AI Agent `--json`), documentación de estrategias y contratos IA, despliegue continuo y hosting de activos públicos como `install.sh`.
   - **Dependencias:** Se apoya en el CI en GitHub Actions para validar que el workspace no afecta al empaquetado ni a los tests del CLI.

3. **CD de Binarios Nativos e Instalador `install.sh`**
   - **Valor:** Alto · **Esfuerzo:** Medio-Bajo · **Riesgo:** Bajo
   - **Alcance:** Compilación multi-plataforma mediante `bun build --compile` (`linux-x64`, `linux-arm64`, `darwin-arm64`, `darwin-x64`, `win32-x64`), publicación en GitHub Releases con checksums SHA-256 y script instalador (`curl -fsSL <url>/install.sh | sh`) que detecta OS/arquitectura, valida el checksum e instala `gfc` en `~/.local/bin` (o `/usr/local/bin`).
   - **Dependencias:** Conecta con el CI en GitHub Actions y con la web estática con Astro (publicación y enlace del instalador).

4. **Sincronización con Rama Origen (`gfc sync`, modo `merge` + `--pull` / `--pull-source`)**
   - **Valor:** Muy Alto · **Esfuerzo:** Medio-Bajo · **Riesgo:** Bajo
   - **Alcance:** Comando `gfc sync` que detecta la rama activa (`detectWorkType`), resuelve su rama origen según la estrategia (`planSync`, incluyendo `release ← main` en `gitflow` para absorber únicamente hotfixes de producción), soporta flags opt-in `--pull` (traer cambios remotos de la rama actual desde `origin`) y `--pull-source` (fast-forward seguro de la rama origen desde `origin` sin cambiar de rama vía `git fetch -- origin refs/heads/<branch>:refs/heads/<branch>`), detecta si ya está al día (`upToDate`) e integra los cambios mediante merge sobre `workBranch` con soporte completo de conflictos (`exitCode: 2`), `snapshots[workBranch]`, `gfc continue` y `gfc abort`.
   - **Dependencias:** Ninguna; reutiliza el `StepRunner`, la detección de `MERGE_HEAD` y el rollback por `snapshots` existentes.

5. **Integración `finish --squash`**
   - **Valor:** Muy Alto · **Esfuerzo:** Medio-Bajo · **Riesgo:** Bajo
   - **Alcance:** Soporte de la operación `SQUASH` en `StepRunner` exclusivamente para `finish` (`git merge --squash`, flags `--squash` / `--no-squash` y `-m/--message`, mensajes por defecto inteligentes filtrando `--no-merges` para convivir con `gfc sync`, detección de conflictos vía `SQUASH_MSG` con guardia anti-pérdida de datos frente a `git reset HEAD` manual, rollback atómico ante fallo de Git hooks y en `gfc abort` mediante `git reset --merge`, borrado local con `deleteLocalBranch({ force: true })` y protección del `merge-base` `main ↔ develop` en `release`/`hotfix` de `gitflow`), además de configuración por defecto opcional `squashOnFinish` en `.gfc.json`.
   - **Dependencias:** Ninguna; `FlowOperationSchema` y `GitPort.deleteLocalBranch` ya estaban preparados en el dominio.

6. **Sincronización Remota Opt-in**
   - **Valor:** Alto · **Esfuerzo:** Medio · **Riesgo:** Medio
   - **Alcance:** Extiende la semilla remota introducida en `gfc sync` (`--pull` y `--pull-source`) con flags explícitos `--fetch` (en `start`), `--push` y `--delete-remote` (en `finish`), configuración opt-in opcional en `.gfc.json` (para proyectos que deseen activar sincronización remota por defecto) y soporte global para repositorios con múltiples remotos (ej. `upstream` + `origin` en flujos basados en forks), manteniendo _local-first_ por defecto. Los pasos de red se ejecutan de forma segura respecto al `StepRunner` y se validan en tests contra repositorios `git --bare` locales.
   - **Dependencias:** Se apoya en las primitivas de `GitPort` introducidas en `gfc sync`.

7. **Estrategia `github-flow`**
   - **Valor:** Medio-Alto · **Esfuerzo:** Bajo · **Riesgo:** Muy Bajo
   - **Alcance:** Integración directa sobre `main` con ramas cortas descriptivas (con prefijos opcionales), reutilizando `GitStrategy` y `StepRunner` sin añadir comandos nuevos.
   - **Dependencias:** Aprovecha `finish --squash` y la sincronización remota opt-in (`--push`) para diferenciarse de `trunk` en flujos orientados a Pull Requests.

8. **Estrategia `env` (Environment Branching + `gfc promote`)**
   - **Valor:** Medio-Alto · **Esfuerzo:** Medio-Alto · **Riesgo:** Bajo-Medio
   - **Alcance:** Ramas longevas por entorno (`main → staging → production`), nuevo comando `gfc promote` y propagación _back-merge_ de `hotfix`, reutilizando el `StepRunner` multi-merge y el sistema de `snapshots` actuales.
   - **Dependencias:** Ninguna bloqueante (se beneficia opcionalmente de la sincronización remota opt-in).

9. **Estrategia `gitlab-flow`**
   - **Valor:** Medio-Bajo · **Esfuerzo:** Bajo-Medio · **Riesgo:** Bajo
   - **Alcance:** Flujo _upstream-first_ sobre `main` vinculado a ramas de entorno de despliegue.
   - **Dependencias:** Reutiliza directamente la primitiva `gfc promote` y la infraestructura de promoción introducidas en la estrategia `env`.

10. **Integración `--rebase` (`finish --rebase` y `sync --rebase`)**
    - **Valor:** Medio-Alto · **Esfuerzo:** Medio-Alto · **Riesgo:** Medio-Alto
    - **Alcance:** Soporte de `REBASE` en `StepRunner` con resolución iterativa de conflictos commit a commit (`REBASE_HEAD` en `continue` y `git rebase --abort` + restauración de `snapshots[workBranch]` en `abort`), habilitando `--rebase` tanto en `finish` como en `gfc sync`, además de configuración por defecto opcional en `.gfc.json`.
    - **Dependencias:** Extiende `gfc sync` (punto 4) con el modo `--rebase`; recomendable abordar tras estabilizar `finish --squash`.

11. **Documentación Centralizada y Autogenerada desde Código (`docs/`)**
    - **Valor:** Medio-Alto · **Esfuerzo:** Medio-Bajo · **Riesgo:** Muy Bajo
    - **Alcance:** Carpeta centralizada `docs/` en la raíz del repositorio con generación automática de Markdown (`docs:gen`) para referencias de comandos, flags, estrategias, esquemas JSON y catálogo de `errorCode` a partir de `command-registry.ts`, `errors.ts` y los modelos Zod v4. Unifica la fuente de contenido que alimenta `AI.md`, `skills/gfc/references/COMMANDS.md` y `website/` (consumiendo `../docs` directamente mediante el Content Layer de Astro sin duplicar archivos).
    - **Dependencias:** Se apoya en la web estática con Astro (punto 2) y en los tests de contrato existentes en `tests/contract/`.

12. **Migración Nativa del Core a Rust (Largo Plazo — Bloqueada)**
    - **Valor:** Medio-Alto · **Esfuerzo:** Alto · **Riesgo:** Medio
    - **Alcance:** Port del core del CLI (`domain/`, `application/`, `infrastructure/`, `ui/`) a Rust (`clap`, `serde`, `schemars`, `strum`, `cliclack`, `cargo-zigbuild`) preservando el scaffolding modular de Clean Architecture y el contrato JSON/`exitCode` para reducir binarios standalone de ~66–76 MB a ~1.5–3 MB manteniendo `--describe` (JSON Schema) y la generación de documentación desde tipos.
    - **Dependencias / Condición de bloqueo:** Bloqueada hasta estabilizar el roadmap funcional en TypeScript y adquirir conocimientos básicos de Rust que garanticen su mantenimiento; la suite existente de tests de caja negra (E2E y contrato) validará el 100% de paridad.
