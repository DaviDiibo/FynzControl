# Memoria Activa del Proyecto ControlFynz

> **Límite Estricto**: Este archivo mantiene el contexto de trabajo activo y NO debe superar las 100 líneas. Para la bitácora de tareas concluidas, consultar `HISTORY.md` bajo demanda.

## 1. Arquitectura y Stack Base
- **Framework**: Expo SDK 58 (React Native 0.88) + Expo Router (`app/` en la raíz).
- **Lenguaje & Tipado**: TypeScript estricto, arrow functions con tipado inline obligatorio (`const Comp = (props: Props): JSX.Element => ...`), cero `any` o `unknown`.
- **Estado y Persistencia**: Zustand con adaptador `safeStorage` centralizado en `src/store/safe-storage.ts` (con respaldo resiliente en memoria). Claves activas: `*-storage-v2`.
- **UI & Tema**: Modo oscuro cyberpunk/neón (`#121212`, tarjetas `#1E1E1E`, acento `#00FFA3`, peligro `#FF453A`). Modales interactivos transparentes, nunca diálogos toscos nativos.
- **Multiplataforma**: Paridad iOS (KeyboardOffset 48dp, Safe Area), Android (KeyboardOffset 0dp, Edge-to-edge) y Web/Tauri Desktop (`useIsWide(768)`).
- **Backend / Infra & Sync**: Offline-First con Supabase (Auth, RLS, PostgreSQL). Sincronización Multi-Dispositivo en `sync-service.ts` y `use-app-hydration.ts`: Pull en hidratación, Focus Sync, Supabase Realtime, Tombstone Queue persistida y debouncing con reintento concurrente.
- **Testing & QA**: Jest 30 + `jest-expo` (174/174 tests aprobados en 8 suites, 100% pass). Verificación doble obligatoria (`npm test` + `npx tsc --noEmit` 0 errores) previo a cerrar cualquier tarea.

## 2. Estado Activo del Sprint y Foco Inmediato
- **Sprint Activo**: Blindaje Contable de Tarjetas, Custodia Multi-Banco y Reactividad (`reactCompiler: true`).
- **Hitos Recientes Concluidos**: `[TASK-CARDS-BILLING-CYCLE-FIX]`, `[TASK-DEBTS-REACT-COMPILER-FIX]`, `[TASK-CUSTODY-CHRONOLOGICAL-FIX]`, `[RELEASE-V1.0.6-DESKTOP-AND-WEB]`.
- **Foco Inmediato / Próximos Pasos**: Evaluación de Release v1.0.7 (escritorio/web) integrando los 3 blindajes contables críticos y seguimiento de sincronización multi-dispositivo.

## 3. Lecciones Aprendidas y Reglas de Oro (Qué NO Hacer)
- ❌ **NO hardcodear la versión de la app (ej. `v1.0.0`) en Configuraciones ni UI**: Consumir siempre `APP_VERSION` (`src/constants/app-version.ts`) y verificar paridad con `package.json`, `app.json` y `src-tauri/tauri.conf.json` vía `npm test` en cada release.
- ❌ **NO envolver métodos/getters de Zustand en `useMemo` con `void slice;` ni tokens `focusRefreshKey` (`reactCompiler: true`)**: React Compiler los purga como código muerto y congela el caché hasta F5. Extraer funciones puras (ej. `computeThirdPartyMonthlyBillingSummary`) recibiendo slices reactivos explícitos y estandarizar comparaciones con `isSameEntityId`.
- ❌ **NO calcular custodia bancaria (`getBankCustodyAmount`) sin simulación cronológica ascendente multi-banco**: Simular por tarjeta en orden ascendente con piso `0` en `card_payment` (pagos pasados jamás devoran abonos futuros; primero descuenta banco pagador, luego FIFO otros bancos) y preservar trazabilidad `cardId`/`cardName` en `ThirdPartyChargeAllocation` y `reimbursement`.
- ❌ **NO mezclar períodos de compras y pagos en ciclos de tarjetas (`card-accounting.ts` / `date-helpers.ts`)**: Separar estrictamente `getExpenseBillingPeriod(date, closingDay)` (compras) de `getCardPaymentBillingPeriod(date, closingDay, paymentDay)` (pagos); retener ciclo `M - 1` entre día `1..paymentDay` si sigue impago (`closingDay > paymentDay`); proyectar/extinguir `personalDebts` de tarjeta por ciclos y nunca retener terceros saldados solo por `currentPeriodPaidAmount > 0`.
- ❌ **NO romper compatibilidad de IDs heredados al renombrar o expandir categorías**: Resolver siempre mediante mapeo contextual (`resolveCategoryName` / `resolveCategoryIcon`, ej. `food` -> `Mercado` / `cart-outline`) para que registros históricos muestren nombre e icono canónicos sin mutar destructivamente la base de datos.
- ❌ **NO mostrar badges de "este mes" en deudas pagadas cuyo próximo pago es en meses subsiguientes**: En deudas bancarias/personales (`personal_debts`), mostrar "AL DÍA" y proyectar la próxima fecha con días relativos (`daysRemainingFormatted`, ej. "Próximo débito: 10 Dic (en 27 días)") sin asociarlo erróneamente a "este mes".
- ❌ **NO permitir que sincronizaciones o upserts revivan registros eliminados (zombis)**: Proteger con trigger `prevent_soft_delete_resurrection` en Postgres y respetar `deleted_at` en `sync-adapters.ts`.
- ❌ **NO omitir autocuración reconstructiva al detectar desajuste en cuotas de terceros**: `reconcileThirdPartyCurrentPeriod` debe reconstruir cuotas amortizadas a partir de transacciones activas de reembolso como fuente de verdad contable irrefutable.
- ❌ **NO revertir abonos a terceros sobrescribiendo snapshots absolutos**: Toda reversión debe operar siempre por **delta relativo** (`appliedAmount`), preservando `initialPaidInstallments`, para garantizar conmutatividad y evitar saldos fantasma al borrar fuera de orden LIFO.
- ❌ **NO ejecutar `syncPull` antes del push local ni dejar `third_party_card_charges` sin escudo de mutación**: `sync-service` protege mutaciones locales de `third_party_card_charges` con escudo persistente (`controlfynz-pending-charge-mutations-v1` + `pushSeq`), drena `syncPush` antes de `syncPull` en `syncAll` y ejecuta `reconcileThirdPartyCurrentPeriod` tras hidratar/sincronizar.
- ❌ **NO mezclar ni renderizar tarjetas de crédito en la entidad `banks`**: La tabla y store `banks` están estrictamente reservados para cuentas de ahorro/corriente. `banks` nunca debe contener ni renderizar entidades que sean tarjetas de crédito (`cards`). El frontend y store deben filtrar (`filterValidBanks`, `realBanks`) descartando coincidencias de ID o nombre con tarjetas para prevenir duplicidades en balances.
- ❌ **NO omitir la sincronización bidireccional de `user_settings` en `sync-service.ts`**: Descargar siempre `user_settings` en `syncPull` para hidratar `useSettingsStore` y sincronizar cambios inmediatamente con `syncPushUserSettings` (upsert por `user_id`) en segundo plano sin bloquear la UI.
- ❌ **NO hardcodear el símbolo `$` ni dejar fallbacks huérfanos en listas o modales de tarjetas**: Usar siempre `getCurrencySymbol(currency)` de `src/utils/currency.ts`, micro-badge `[ COP ]` / `[ USD ]` (`getCurrencyBadgeLabel`) en Dashboard, y propagar `currencySymbol` a componentes memoizados (`TransactionItemCard` con `arePropsEqual`).
- ❌ **NO purgar tiendas de dominio si `currentUser` es `null` o durante la hidratación**: Solo purgar si `currentUser` existe y su ID difiere de la nueva sesión, o en `SIGNED_OUT` explícito.
- ❌ **NO disparar sincronización en background sin debouncing cancelable ni reintento**: En `triggerBackgroundPush`, aplicar debouncing con `clearTimeout` y bandera `hasPendingPushRequest`.
- ❌ **NO duplicar implementaciones privadas de `safeStorage`**: Consumir siempre desde `src/store/safe-storage.ts`. Prohibido recrear copias locales en tiendas.
- ❌ **NO comparar IDs bancarios directamente con `===`**: Usar siempre `isSameBankId(a, b)` con normalización `toDeterministicUuid` para evitar desajustes UUID vs local con Supabase.
- ❌ **NO omitir clamping de fin de mes en `closingDay` de tarjetas**: Aplicar `Math.min(Math.max(1, closingDay), maxDaysInMonth)` para meses de 28/29/30 días.
- ❌ **NO forzar `lastPaymentDate = undefined` al revertir pagos si la deuda aún conserva abonos vigentes**: Preservar la fecha histórica si `hasRemainingPayments` es verdadero.
- ❌ **NO exportar helpers sin consumidor externo ni dejar código muerto (Zero Dead Code)**: Auditar dependencias huérfanas y purgar exports no consumidos (`isValidUuid`, etc.).
- ❌ **NO usar ScrollView en listas extensas ni recrear componentes de búsqueda**: Usar `FlatList` virtualizado con modelo aplanado (`header` e `item`), `keyExtractor` determinista y `ListHeaderComponent` memoizado.
- ❌ **NO omitir memoización ni comparador fino en tarjetas de lista**: Envolver `TransactionItemCard` con `React.memo` y `arePropsEqual` para evitar re-renderizados masivos.
- ❌ **NO usar alertas nativas ni `window.confirm`**: Usar siempre componentes `<Modal transparent>` con diseño Cyberpunk y spinners integrados.
- ❌ **NO silenciar fallos de RPCs destructivos de cuenta**: `deleteAccount` jamás debe cerrar sesión o purgar datos locales si el servidor rechaza el RPC.
- ❌ **NO bloquear rutas informativas públicas en el Auth Gate**: Declarar siempre las rutas legales (`terms`, `privacy`) en `PUBLIC_ROUTES` en `app/_layout.tsx`.
- ❌ **NO registrar eventos Realtime sin purgar canales previos en `supabase.getChannels()`**: Siempre remover instancias previas con `supabase.removeChannel()`.
- ❌ **NO cerrar sesión sin confirmación explícita ni omitir `paddingBottom: 110` en tabs**: Proteger con diálogo confirmatorio y mantener espacio inferior en scrolls.
- ❌ **NO permitir que el título de la pestaña web muestre rutas internas o parámetros de OAuth**: Fijar `<title>ControlFynz</title>` en el layout raíz.
- ❌ **NO mostrar transacciones sin orden cronológico estricto**: Ordenar siempre transacciones descendentemente por timestamp (`b.date - a.date`).
- ❌ **NO ignorar `'INITIAL_SESSION'` al sincronizar sesiones persistentes**: Escuchar siempre `'INITIAL_SESSION'` para disparar `syncAll` tras recarga.
- ❌ **NO mostrar badge verde "En plazo" en deudas que alertan en el widget del Dashboard**: Alertas entre 4 y 7 días deben usar nivel `warning` (`#FFD60A`).
- ❌ **NO omitir `relatedDebtId` o `relatedLoanId` al generar transacciones vinculadas a deudas**: Mantener siempre la trazabilidad relacional.
- ❌ **NO exigir `newRemaining === 0` exacto en compras a cuotas de terceros**: Liquidar con `newRemaining <= 0.05` para tolerar residuo IEEE-754.
- ❌ **NO reducir la cuota mensual de consumos de terceros en el extracto por abonos previos**: El extracto debe exigir la cuota pactada completa (`normalQuota`).
- ❌ **NO usar `calculateRecurringDueDate` para tarjetas de crédito**: Usar siempre `getCardBillingCycleDates(closingDay, paymentDay, refDate, targetPeriod)`.
- ❌ **NO duplicar cálculos de ciclo ni abonos inline para tarjetas**: Usar siempre `computeCardBillingStatement`.
- ❌ **NO usar `Math.floor((total - rem) / monthly)` directamente con decimales**: Usar siempre `getEffectivePaidInstallments`.
- ❌ **NO incrementar ciegamente el número de cuota activa al pagar el ciclo en curso**: Mantener "Cuota X de Y • Cubierta" hasta el corte del siguiente ciclo.
- ❌ **NO proyectar consumos en cuotas sumando meses ciegamente**: Usar siempre `getProjectedCardBillingPeriod` y `getProjectedInstallmentInfo`.
- ❌ **NO omitir `presentation: 'transparentModal'` en Stacks anidados de modales en Web**.
- ❌ **NO usar `AsyncStorage.clear()` para reseteos**: Usar purga granular selectiva por store.
- ❌ **NO modificar estilos ni layouts visuales preexistentes** sin solicitud explícita (`Visual Freeze`).
- ❌ **NO renderizar opciones o enlaces de descarga en Android/iOS nativo**: Mantener `AppDownloadsCard` exclusivamente visible en Web y Tauri (`Platform.OS !== 'web' && !isTauri()` retorna `null`).
- ❌ **NO mostrar banners informativos descartables sin persistencia versionada**: Usar siempre `safeStorage` con clave versionada (ej. `'controlfynz_beta_banner_dismissed_v1'`).
- ❌ **NO dar por concluida una tarea sin verificación doble**: Mandatorio `npm test` (100% pass) y `npx tsc --noEmit` (0 errores).

## 4. Bugs Críticos Resueltos & Blindajes
- **Motor Determinista de Ciclos de Tarjetas (`date-helpers.ts` / `card-accounting.ts` / UI tarjetas)**: Separación estricta de `getExpenseBillingPeriod` vs `getCardPaymentBillingPeriod`, `targetPeriod` en `getCardBillingCycleDates`, retención del ciclo `M - 1` entre día `1..paymentDay` si sigue impago, proyección/extinción por ciclos de `personalDebts` de tarjeta y filtro por ciclo de terceros saldados. 170/170 tests en verde.
- **Reactividad Compatible con React Compiler en Deudas (`debts-store.ts` / `debts.tsx`)**: Eliminación de `useMemo` con `void slice;` y `focusRefreshKey` (purgados por `reactCompiler: true`), extracción de funciones puras (`computeThirdPartyMonthlyBillingSummary`) sobre slices reactivos explícitos, purga de código muerto y estandarización con `isSameEntityId`. 164/164 tests en verde.
- **Custodia Bancaria Cronológica Multi-Banco (`debts-store.ts` / `transactions-store.ts` / `debts.tsx`)**: Simulación ascendente por tarjeta en `getBankCustodyAmount` con piso `0` en `card_payment` (banco pagador primero, luego FIFO otros bancos) y trazabilidad de `cardId`/`cardName` en `ThirdPartyChargeAllocation` y `reimbursement`. 160/160 tests en verde.
- **Expansión de Categorías y Retrocompatibilidad Contextual (`categories.ts` / `transactions-store.ts`)**: Catálogo optimizado con nombres concisos (`Mercado`, `Restaurantes`, `Bares`, `Deportes`, `Viáticos`, `Reembolsos`). Resolución contextual retrocompatible de IDs preexistentes (`food` -> `Mercado` / `cart-outline`) sin mutación destructiva de base de datos. 153/153 tests en verde (8 suites).
- **UX Temporal y Estado Al Día en Deudas (`date-helpers.ts` / `debts.tsx` / `debts/[id].tsx`)**: Sustitución de badge ambiguo "AL DÍA ESTE MES" por "AL DÍA" y proyección de días relativos con `formatDaysRemaining` / `daysRemainingFormatted` (ej. "Próximo débito: 10 Dic (en 27 días)") sin fijar al mes en curso. 147/147 tests en verde.
- **Autocuración Reconstructiva de Abonos y Blindaje Anti-Zombi (`debts-store.ts` / `sync-adapters.ts` / Supabase)**: Saneamiento de las 5 compras de Junior con R$ 800.00 de abonos activos. Triggers en Postgres `prevent_soft_delete_resurrection` contra resurrección en upserts. Autocuración en `reconcileThirdPartyCurrentPeriod` reconstruyendo cuotas desde transacciones de reembolso. 147/147 tests en verde.
- **Reversión por Deltas y Escudo Sync en Cargos de Terceros (`debts-store.ts` / `sync-service.ts` / `debts.tsx`)**: Reversión conmutativa por `appliedAmount`, protección de `initialPaidInstallments` en `revertThirdPartyPersonAbono`, reconciliación `reconcileThirdPartyCurrentPeriod`, escudo `PENDING_CHARGE_MUTATIONS` (`pushSeq`) + push-before-pull + aislamiento por tabla en `syncPush`, resumen unificado en `debts.tsx` y saneamiento de `JIM.COM` en Supabase. 146/146 tests en verde.
- **Aislamiento Estricto y Saneamiento Bancos vs Tarjetas (`cards-store.ts` / `index.tsx` / Supabase)**: Soft-delete de 4 tarjetas duplicadas en tabla remota `banks`. Blindaje reactivo en `Dashboard` con `realBanks` (exclusión por ID y nombre) y blindaje en `cards-store.ts` con purga preventiva (`filterValidBanks`, `purgeInvalidBanks`) e inmunidad en rehidratación `safeStorage`. 142/142 tests en verde.
- **Estandarización de Divisas y Sincronización Cloud (`currency.ts` / `user_settings`)**: Sistema de moneda completado de punta a punta (Fase 1 Frontend local con micro-badge y erradicación de `$` hardcodeado; Fase 2 sincronización bidireccional resiliente en Supabase `user_settings`). 142 tests unitarios en verde.
- **Banner Beta y Canal de Feedback en Dashboard**: Componente `BetaBanner` descartable con clave versionada en `safeStorage`, botón mailto a `fynzcontrol0627@gmail.com` e inserción con gap nativo.
- **Rendimiento de Listas en Móvil y Memoización Fina**: `FlatList` virtualizado en `transactions.tsx` con modelo aplanado y memoización de `TransactionItemCard` con `arePropsEqual`.
- **Poda de Dependencias y Cero Código Muerto**: Purga de paquetes huérfanos y exports no consumidos; saneamiento de listener en `session.ts`.
- **Desajuste de Saldo Bancario y Fechas de Tarjeta**: Comparación con `isSameBankId`, clamping de `closingDay` y preservación de `lastPaymentDate` en abonos vigentes.
- **Resiliencia de Sincronización y Sesión Supabase**: Debouncing con reintento en push, escucha de `'INITIAL_SESSION'`, reconexión Realtime por visibilidad y guarda asíncrona de token JWT en hidratación.
- **Liquidación Exacta e Invarianza de Deudas y Tarjetas**: Consolidación de cuotas de tarjeta con `monthsDiff`, proyección multi-período, absorción de residuo IEEE-754 (`<= 0.05`), exigencia de `normalQuota` y baja inmediata en Supabase.
- **Blindaje Multiplataforma y Desktop Updater**: Layout responsivo en tarjetas (`maxWidth: 1150`), `transparentModal` en web/Tauri, sanitización de errores de Rust/Tauri y descargas exclusivas en web/desktop.

## 5. Referencia Histórica
- Para la bitácora histórica completa de tareas concluidas, archivos modificados y trazabilidad técnica, consultar bajo demanda: `HISTORY.md`.
