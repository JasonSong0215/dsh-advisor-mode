window.__ModuleLoader__.load({
  id: 'dsh-advisor-mode',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useState, useEffect, useCallback, useSyncExternalStore } = React

    /** Dictionary namespace owned by this plugin. */
    const NS = 'advisor'
    /** Config namespace = the Host plugin's `export const name` (must match exactly). */
    const SETTINGS_NS = 'advisor-mode'
    /**
     * Package name — the id this bundle was registered under, and the `key` a
     * `plugins.bundle.config` entry is addressed by. It must equal package.json's
     * `name`: the runtime registers the browser factory under that id and looks
     * it up by the installed package name, so a stale value here means the chip
     * and the settings card never mount.
     */
    const BUNDLE_KEY = 'dsh-advisor-mode'
    const STYLE_ID = 'advisor-mode-styles'

    /**
     * A client bundle ships no stylesheet and the host has no stylesheet hook, so
     * the chip and the card carry their own rules. Injected once, id-guarded so a
     * hot reload does not stack copies.
     */
    const CSS = `
.advisor-chip-wrap{display:inline-flex;align-items:center;gap:6px}
.advisor-chip{display:inline-flex;align-items:center;gap:6px;height:26px;padding:0 10px;border-radius:999px;border:1px solid rgba(128,128,128,.4);background:transparent;color:inherit;font-size:12px;line-height:1;cursor:pointer;font-family:inherit;transition:background .15s,border-color .15s,color .15s}
.advisor-chip:hover:not(:disabled){background:rgba(128,128,128,.14)}
.advisor-chip:disabled{opacity:.45;cursor:default}
.advisor-chip-dot{width:6px;height:6px;border-radius:50%;background:currentColor;opacity:.35;flex:none}
.advisor-chip-on{border-color:#4c8bf5;color:#4c8bf5;background:rgba(76,139,245,.14)}
.advisor-chip-on .advisor-chip-dot{opacity:1;box-shadow:0 0 0 3px rgba(76,139,245,.22)}
.advisor-chip-error{font-size:11px;color:#d9534f}
.advisor-chip-group{display:inline-flex;align-items:stretch;border:1px solid rgba(128,128,128,.4);border-radius:999px;overflow:hidden}
.advisor-chip-group .advisor-chip{border:0;border-radius:0;height:24px}
.advisor-chip-caret{display:inline-flex;align-items:center;height:24px;padding:0 8px;border:0;border-left:1px solid rgba(128,128,128,.3);background:transparent;color:inherit;font-size:11px;font-family:inherit;cursor:pointer;max-width:150px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.advisor-chip-caret:hover:not(:disabled){background:rgba(128,128,128,.14)}
.advisor-chip-caret:disabled{opacity:.45;cursor:default}
.advisor-chip-group:has(.advisor-chip-on){border-color:#4c8bf5}
.advisor-menu{position:absolute;bottom:calc(100% + 6px);left:0;z-index:40;min-width:200px;max-height:320px;overflow:auto;padding:6px;border-radius:10px;border:1px solid rgba(128,128,128,.35);background:Canvas;color:CanvasText;box-shadow:0 8px 24px rgba(0,0,0,.18)}
.advisor-chip-wrap{position:relative}
.advisor-menu-head{padding:4px 8px 6px;font-size:11px;opacity:.6}
.advisor-menu-search{position:sticky;top:0;z-index:1;display:block;width:100%;height:26px;margin:0 0 4px;padding:0 8px;border-radius:6px;border:1px solid rgba(128,128,128,.4);background:Canvas;color:CanvasText;font-size:12px;font-family:inherit;box-sizing:border-box}
.advisor-menu-search:focus{outline:2px solid #4c8bf5;outline-offset:-1px}
.advisor-menu-group{padding-top:4px}
.advisor-menu-group-name{padding:2px 8px;font-size:10px;letter-spacing:.04em;text-transform:uppercase;opacity:.5}
.advisor-menu-item{display:block;width:100%;text-align:left;padding:5px 8px;border:0;border-radius:6px;background:transparent;color:inherit;font-size:12px;font-family:inherit;cursor:pointer;white-space:nowrap}
.advisor-menu-item:hover:not(:disabled){background:rgba(128,128,128,.16)}
.advisor-menu-item:disabled{opacity:.45;cursor:default}
.advisor-menu-item-on{color:#4c8bf5;font-weight:500}
.advisor-menu-empty{padding:6px 8px;font-size:12px;opacity:.55}
.advisor-card{display:flex;flex-direction:column;gap:12px}
.advisor-card-hint{margin:0;font-size:12px;line-height:1.6;opacity:.72}
.advisor-field{display:flex;flex-direction:column;gap:5px;font-size:12px}
.advisor-field>span:first-child{opacity:.72}
.advisor-field select,.advisor-field input[type=text]{height:28px;padding:0 8px;border-radius:6px;border:1px solid rgba(128,128,128,.4);background:transparent;color:inherit;font-size:12px;font-family:inherit}
.advisor-field select:disabled,.advisor-field input:disabled{opacity:.5}
.advisor-field-check{flex-direction:row;align-items:center;gap:7px}
.advisor-field-check>span{opacity:.9;font-size:12px}
.advisor-card-actions{display:flex;gap:8px}
.advisor-card-actions button{height:28px;padding:0 14px;border-radius:6px;border:1px solid rgba(128,128,128,.4);background:transparent;color:inherit;font-size:12px;font-family:inherit;cursor:pointer}
.advisor-card-actions button:first-child{background:#4c8bf5;border-color:transparent;color:#fff}
.advisor-card-actions button:disabled{opacity:.5;cursor:default}
.advisor-card-note{margin:0;font-size:12px}
`

    function ensureStyles() {
      if (typeof document === 'undefined') return () => {}
      if (document.getElementById(STYLE_ID) !== null) return () => {}
      const el = document.createElement('style')
      el.id = STYLE_ID
      el.textContent = CSS
      document.head.appendChild(el)
      return () => { el.remove() }
    }

    /**
     * Composer chip over the Host-computed `advisor` projection. The projection
     * is the only source of truth: a `/advisor` committed in any client shows up
     * here without client-side optimism.
     */
    function AdvisorChip(props) {
      const { useProjection, sessionId, t, toggle, loadCatalog, setRoute } = props
      const state = useProjection('advisor')
      const [busy, setBusy] = useState(false)
      const [error, setError] = useState(null)
      const [open, setOpen] = useState(false)
      const [catalog, setCatalog] = useState(null)
      const [query, setQuery] = useState('')

      // Absent when the Host half is not composed: render nothing rather than a
      // dead button.
      if (state === undefined) return null

      const on = state.enabled === true
      const pending = state.pending === true

      // The session route lives in the projection; '' means "inherit the profile".
      const provider = String(state.provider ?? '')
      const model = String(state.model ?? '')
      const effort = String(state.reasoningEffort ?? '')

      // Only fetch the catalog when the menu is opened: it is a network call and
      // most sessions never touch it.
      useEffect(() => {
        if (!open || catalog !== null || loadCatalog === undefined) return undefined
        let alive = true
        loadCatalog().then(
          value => { if (alive) setCatalog(value ?? { groups: [] }) },
          () => { if (alive) setCatalog({ groups: [] }) },
        )
        return () => { alive = false }
      }, [open])

      const click = () => {
        setBusy(true)
        setError(null)
        toggle(on ? 'off' : 'on').then(
          failure => { setBusy(false); setError(failure) },
          reason => { setBusy(false); setError(reason instanceof Error ? reason.message : String(reason)) },
        )
      }

      const choose = (nextProvider, nextModel, nextEffort) => {
        setBusy(true)
        setError(null)
        setOpen(false)
        setRoute({ provider: nextProvider, model: nextModel, reasoningEffort: nextEffort }).then(
          failure => { setBusy(false); setError(failure) },
          reason => { setBusy(false); setError(reason instanceof Error ? reason.message : String(reason)) },
        )
      }

      // What to show on the chip: the chosen model's display name, else the label.
      const groups = Array.isArray(catalog?.groups) ? catalog.groups : []
      const routable = new Set(Array.isArray(catalog?.routableProviders) ? catalog.routableProviders : [])
      const offered = routable.size === 0 ? groups : groups.filter(group => routable.has(group.id))
      const groupName = offered.find(group => group.id === provider)?.name
      const modelName = (offered.find(group => group.id === provider)?.models ?? [])
        .find(candidate => candidate.id === model)?.name
      const routeLabel = modelName ?? (model !== '' ? model : '')
      const triggerTitle = routeLabel === ''
        ? t('chip.onTitle')
        : t('chip.modelTitle', { route: [provider, model, effort].filter(p => p !== '').join('/') })

      const disabled = busy || pending || sessionId === undefined

      // Substring filter over model name + id. Providers are not filtered: with a
      // handful of models the grouping is the map, and dropping a group heading
      // loses context without saving any scrolling.
      const needle = query.trim().toLowerCase()
      const matches = (candidate) => needle === ''
        || String(candidate.name ?? '').toLowerCase().includes(needle)
        || String(candidate.id ?? '').toLowerCase().includes(needle)
      const filtered = offered
        .map(group => ({ ...group, models: (group.models ?? []).filter(matches) }))
        .filter(group => group.models.length > 0)

      // Enter picks the first visible hit, so the field is usable without the mouse.
      const firstHit = filtered[0]?.models?.[0]
      const onQueryKeyDown = (event) => {
        if (event.key === 'Escape') { setOpen(false); return }
        if (event.key !== 'Enter' || firstHit === undefined) return
        event.preventDefault()
        choose(filtered[0].id, firstHit.id, '')
      }

      const menu = !open ? null : h('div', { className: 'advisor-menu', role: 'menu' },
        h('div', { className: 'advisor-menu-head' }, t('menu.title')),
        h('input', {
          type: 'search',
          className: 'advisor-menu-search',
          value: query,
          placeholder: t('menu.search'),
          'aria-label': t('menu.search'),
          disabled: busy,
          autoFocus: true,
          onChange: event => setQuery(event.target.value),
          onKeyDown: onQueryKeyDown,
        }),
        // The inherit entry stays pinned and is not filtered: it is an escape
        // hatch, not a model.
        needle === '' ? h('button', {
          type: 'button',
          role: 'menuitemradio',
          'aria-checked': provider === '',
          className: provider === '' ? 'advisor-menu-item advisor-menu-item-on' : 'advisor-menu-item',
          disabled: busy,
          onClick: () => choose('', '', ''),
        }, t('menu.inherit')) : null,
        offered.length === 0
          ? h('div', { className: 'advisor-menu-empty' }, t('menu.empty'))
          : filtered.length === 0
            ? h('div', { className: 'advisor-menu-empty' }, t('menu.noMatch'))
            : filtered.map(group => h('div', { key: group.id, className: 'advisor-menu-group' },
              h('div', { className: 'advisor-menu-group-name' }, group.name),
              group.models.map(candidate => h('button', {
                key: candidate.id,
                type: 'button',
                role: 'menuitemradio',
                'aria-checked': provider === group.id && model === candidate.id,
                className: provider === group.id && model === candidate.id
                  ? 'advisor-menu-item advisor-menu-item-on'
                  : 'advisor-menu-item',
                disabled: busy,
                onClick: () => choose(group.id, candidate.id, ''),
              }, candidate.name)))),
      )

      return h('span', { className: 'advisor-chip-wrap' },
        h('span', { className: 'advisor-chip-group' },
          h('button', {
            type: 'button',
            className: on ? 'advisor-chip advisor-chip-on' : 'advisor-chip',
            'aria-pressed': on,
            'aria-label': t(on ? 'chip.on' : 'chip.off'),
            title: t(on ? 'chip.onTitle' : 'chip.offTitle'),
            disabled,
            onClick: click,
          },
          h('span', { className: 'advisor-chip-dot', 'aria-hidden': true }),
          t('chip.label')),

          // The caret only opens the model menu; it does not toggle the mode.
          h('button', {
            type: 'button',
            className: 'advisor-chip-caret',
            'aria-haspopup': 'menu',
            'aria-expanded': open,
            'aria-label': t('chip.modelAria'),
            title: triggerTitle,
            disabled,
            onClick: () => setOpen(!open),
          }, routeLabel === '' ? '▾' : `${routeLabel} ▾`)),

        menu,
        error === null ? null : h('span', { className: 'advisor-chip-error', role: 'status', title: error }, t('chip.failed')),
      )
    }

    /**
     * Settings card: the advisor's model route and auto-consult switch. Values
     * live in the Host config namespace, whose fields are `volatile`, so a save
     * applies to the next consultation without restarting the plugin.
     */
    function AdvisorCard(props) {
      const { view, t, form, loadCatalog } = props
      const [draft, setDraft] = useState(null)
      const [catalog, setCatalog] = useState(null)
      const [saving, setSaving] = useState(false)
      const [note, setNote] = useState(null)

      // The host calls this slot twice: a summary pass (`{view:'summary'}`) and the
      // page pass (`{view:'page'}`). All hooks must stay ABOVE the summary return
      // below: an early return that skips a hook changes the hook count between
      // passes, which React rejects. That is why `form` is tolerated as undefined
      // here instead of being branched on.
      //
      // `form` is a ConfigFormController: a snapshot store, not a plain object.
      // It exposes `getSnapshot()` / `subscribe()` / `mutate(ops, revision)`.
      // There is no `form.state` property, and reading one would pin the card
      // to whatever the value was on first render. `useSyncExternalStore` is
      // the correct binding: `mutate` succeeds, the host pushes a fresh view
      // back through `mirror.acceptView`, and this re-renders.
      const subscribeForm = useCallback(
        listener => (form === undefined ? () => {} : form.subscribe(listener)),
        [form],
      )
      const readForm = useCallback(
        () => (form === undefined ? undefined : form.getSnapshot()),
        [form],
      )
      const state = useSyncExternalStore(subscribeForm, readForm)

      // Load the model catalog once the card is actually shown.
      useEffect(() => {
        if (view !== 'page' || loadCatalog === undefined) return undefined
        let alive = true
        loadCatalog().then(
          value => { if (alive) setCatalog(value) },
          () => {},
        )
        return () => { alive = false }
      }, [view])

      if (view === 'summary') return t('card.summary')
      if (state === undefined) return h('div', { className: 'advisor-card' }, t('card.unavailable'))
      if (state.status === 'loading') return h('div', { className: 'advisor-card' }, t('card.loading'))
      if (state.status === 'unavailable') return h('div', { className: 'advisor-card' }, t('card.unavailable'))

      const value = state.value ?? {}
      const seeded = draft ?? {
        provider: String(value.provider ?? ''),
        model: String(value.model ?? ''),
        reasoningEffort: String(value.reasoningEffort ?? ''),
        autoConsult: value.autoConsult !== false,
        enabledByDefault: value.enabledByDefault === true,
      }

      // `routableProviders` rides on the catalog response, not on the saved config:
      // a provider with no live model would save fine and then fail at consult time.
      const groups = Array.isArray(catalog?.groups) ? catalog.groups : []
      const routable = new Set(Array.isArray(catalog?.routableProviders) ? catalog.routableProviders : [])
      const offered = routable.size === 0 ? groups : groups.filter(group => routable.has(group.id))
      const selectedGroup = offered.find(group => group.id === seeded.provider)
      const models = selectedGroup?.models ?? []
      const efforts = (models.find(model => model.id === seeded.model)?.reasoning?.efforts) ?? []
      const writable = state.writable === true
      const patch = next => setDraft({ ...seeded, ...next })

      const save = async () => {
        setSaving(true)
        setNote(null)
        try {
          // Only the five volatile fields. `persona` / `timeoutSeconds` /
          // `maxInputChars` are plain fields, and writing them through mutate()
          // throws `Config field "…" is not volatile`.
          const ok = await form.mutate([
            { op: 'set', path: ['provider'], value: seeded.provider },
            { op: 'set', path: ['model'], value: seeded.model },
            { op: 'set', path: ['reasoningEffort'], value: seeded.reasoningEffort },
            { op: 'set', path: ['autoConsult'], value: seeded.autoConsult },
            { op: 'set', path: ['enabledByDefault'], value: seeded.enabledByDefault },
          ], state.revision)
          setNote(ok ? t('card.saved') : t('card.rejected'))
          if (ok) setDraft(null)
        } catch (reason) {
          setNote(reason instanceof Error ? reason.message : String(reason))
        } finally {
          setSaving(false)
        }
      }

      return h('div', { className: 'advisor-card' },
        h('p', { className: 'advisor-card-hint' }, t('card.hint')),

        h('label', { className: 'advisor-field' },
          h('span', null, t('card.provider')),
          h('select', {
            value: seeded.provider,
            disabled: !writable || saving,
            onChange: event => patch({ provider: event.target.value, model: '' }),
          },
          h('option', { value: '' }, t('card.inherit')),
          offered.map(group => h('option', { key: group.id, value: group.id }, group.name)))),

        h('label', { className: 'advisor-field' },
          h('span', null, t('card.model')),
          h('select', {
            value: seeded.model,
            disabled: !writable || saving || seeded.provider === '',
            onChange: event => patch({ model: event.target.value }),
          },
          h('option', { value: '' }, t('card.inherit')),
          models.map(model => h('option', { key: model.id, value: model.id }, model.name)))),

        h('label', { className: 'advisor-field' },
          h('span', null, t('card.effort')),
          efforts.length === 0
            // No catalog entry for this model: a free-text value would be a guess,
            // so keep it editable but say where the value comes from.
            ? h('input', {
              type: 'text',
              value: seeded.reasoningEffort,
              placeholder: t('card.effortPlaceholder'),
              disabled: !writable || saving,
              onChange: event => patch({ reasoningEffort: event.target.value }),
            })
            : h('select', {
              value: seeded.reasoningEffort,
              disabled: !writable || saving,
              onChange: event => patch({ reasoningEffort: event.target.value }),
            },
            h('option', { value: '' }, t('card.inherit')),
            efforts.map(effort => h('option', { key: effort.id, value: effort.id }, effort.name)))),

        h('label', { className: 'advisor-field advisor-field-check' },
          h('input', {
            type: 'checkbox',
            checked: seeded.autoConsult,
            disabled: !writable || saving,
            onChange: event => patch({ autoConsult: event.target.checked }),
          }),
          h('span', null, t('card.autoConsult'))),

        h('label', { className: 'advisor-field advisor-field-check' },
          h('input', {
            type: 'checkbox',
            checked: seeded.enabledByDefault,
            disabled: !writable || saving,
            onChange: event => patch({ enabledByDefault: event.target.checked }),
          }),
          h('span', null, t('card.enabledByDefault'))),

        h('div', { className: 'advisor-card-actions' },
          h('button', { type: 'button', disabled: !writable || saving, onClick: save },
            saving ? t('card.saving') : t('card.save')),
          draft === null ? null : h('button', {
            type: 'button', disabled: saving, onClick: () => { setDraft(null); setNote(null) },
          }, t('card.discard'))),

        note === null ? null : h('p', { className: 'advisor-card-note', role: 'status' }, note),
      )
    }

    return {
      name: 'advisor-mode-client',
      // Only services this code actually calls. A client `inject` is a hard
      // requirement: when one named service is absent, `apply` never runs, the
      // Host still reports the plugin active, and the chip and the settings card
      // both disappear with no error anywhere. That mistake shipped twice before.
      //
      // `configForms` IS needed as of v3.0.4: the settings card reads its own form
      // through `configForms.get('advisor-mode')`. An earlier version tried to
      // avoid the dependency and got a card that could never load. The chip is
      // registered OUTSIDE the `whileServed` gate, so if a profile removes the
      // settings surface the on/off control still works.
      inject: ['slots', 'locale', 'remote', 'remote.commands', 'remote.session', 'configForms'],
      apply(ctx) {
        const t = ctx.locale.bind(NS)

        // No stylesheet pipeline exists for a client bundle; own the rules here.
        ctx.effect(() => ensureStyles(), 'advisor: styles')

        ctx.effect(() => ctx.locale.register(NS, {
          zh: {
            'chip.label': '顾问',
            'chip.on': '顾问模式已开启，点击关闭',
            'chip.off': '顾问模式已关闭，点击开启',
            'chip.onTitle': '每轮请求前由只读顾问复核一次；点击关闭',
            'chip.offTitle': '开启后每轮请求前由只读顾问复核；点击开启',
            'chip.failed': '切换失败',
            'chip.modelAria': '选择顾问使用的模型',
            'chip.modelTitle': '本轮顾问使用 {route}；点击更换',
            'menu.title': '顾问模型（仅本会话）',
            'menu.inherit': '沿用设置里的默认',
            'menu.empty': '没有可用模型',
            'menu.search': '搜索模型…',
            'menu.noMatch': '没有匹配的模型',
            'card.summary': '顾问模式：选择顾问使用的模型，控制是否每轮自动复核。',
            'card.loading': '正在读取配置…',
            'card.unavailable': '该配置命名空间当前不可用。',
            'card.hint': '顾问只读：能读文件、能搜代码，不能写、不能改、不能执行命令。留空表示沿用主会话的模型。',
            'card.provider': '服务商',
            'card.model': '模型',
            'card.effort': '推理力度',
            'card.effortPlaceholder': '留空使用默认',
            'card.autoConsult': '每轮自动请顾问复核一次',
            'card.enabledByDefault': '新会话默认开启顾问模式',
            'card.inherit': '（沿用主会话）',
            'card.save': '保存',
            'card.saving': '保存中…',
            'card.discard': '放弃修改',
            'card.saved': '已保存，下一次咨询立即生效。',
            'card.rejected': '保存被拒绝：配置可能被更高优先级的层覆盖。',
          },
          en: {
            'chip.label': 'Advisor',
            'chip.on': 'Advisor mode is on; click to turn it off',
            'chip.off': 'Advisor mode is off; click to turn it on',
            'chip.onTitle': 'A read-only advisor reviews each request first; click to turn off',
            'chip.offTitle': 'Turn on to have a read-only advisor review each request; click to turn on',
            'chip.failed': 'Switch failed',
            'chip.modelAria': 'Choose the model this session\'s advisor uses',
            'chip.modelTitle': 'This session\'s advisor uses {route}; click to change',
            'menu.title': 'Advisor model (this session only)',
            'menu.inherit': 'Use the configured default',
            'menu.empty': 'No models available',
            'menu.search': 'Search models…',
            'menu.noMatch': 'No matching model',
            'card.summary': 'Advisor mode: choose the advisor model and whether every turn is reviewed.',
            'card.loading': 'Reading configuration…',
            'card.unavailable': 'This configuration namespace is unavailable.',
            'card.hint': 'The advisor is read-only: it can read files and search code, but cannot write, edit, or run commands. Leave a field empty to inherit the session model.',
            'card.provider': 'Provider',
            'card.model': 'Model',
            'card.effort': 'Reasoning effort',
            'card.effortPlaceholder': 'Empty uses the default',
            'card.autoConsult': 'Consult the advisor automatically on every turn',
            'card.enabledByDefault': 'Start new sessions with the advisor on',
            'card.inherit': '(inherit from session)',
            'card.save': 'Save',
            'card.saving': 'Saving…',
            'card.discard': 'Discard',
            'card.saved': 'Saved; the next consultation uses it.',
            'card.rejected': 'Save rejected: a higher-priority layer may override this configuration.',
          },
        }), 'advisor: dictionaries')

        // ① Composer chip: toggles the session's logged mode through the Host
        //    command and reads the state back from the projection.
        ctx.slots.inject('conversation.input.left', () => ctx.slots.register({
          name: 'conversation.input.left',
          id: 'advisor-mode',
          order: 12,
          locale: NS,
          inject: sessionId => ({
            sessionId,
            toggle: async (arg) => {
              const result = await ctx.remote.commands.execute(sessionId, `/advisor ${arg}`, [])
              if (!result.ok) return `${result.error.message} (${result.error.code})`
              if (result.value === undefined) return 'unknown command: /advisor'
              const outcome = result.value.result
              return outcome.kind === 'error' ? outcome.text : null
            },
            // Same catalog as the settings card; only fetched when the menu opens.
            loadCatalog: async () => {
              const response = await ctx.remote.session.modelCatalog()
              return response?.ok === true ? (response.value ?? null) : null
            },
            // Per-session route: goes through the command so the projection folds
            // it and it replays on resume — never a direct settings write.
            // Space-separated, not `/`-joined: a model id may itself contain a `/`,
            // which would be sliced into the wrong provider/model/effort.
            setRoute: async ({ provider, model, reasoningEffort }) => {
              const spec = [provider, model, reasoningEffort].filter(part => part !== '').join(' ')
              const result = await ctx.remote.commands.execute(sessionId, `/advisor model ${spec}`.trim(), [])
              if (!result.ok) return `${result.error.message} (${result.error.code})`
              if (result.value === undefined) return 'unknown command: /advisor model'
              const outcome = result.value.result
              return outcome.kind === 'error' ? outcome.text : null
            },
          }),
        }, AdvisorChip))

        // ② Settings card, registered on the BUNDLE-config slot.
        //
        // Three wrong attempts preceded this one, all worth recording:
        //   1. `plugins.row.config` with key `${pkg}#${rowId}` — the row showed a
        //      Configure button, but `RowDetail` looks the form up with
        //      `formFor(openRow.rowId)` while `describe()` keys forms by
        //      `entry.options.id`, so the two strings never matched and the panel
        //      said "unavailable".
        //   2. `plugins.item` with `id:'advisor'` — that slot is the built-in item
        //      list (settings pages, skill centre, ...). A bundle is not an item, so
        //      nothing appeared where a bundle's configuration belongs.
        //   3. Reading `form.state` — a ConfigFormController has no `state`
        //      property; it is a snapshot store (getSnapshot/subscribe/mutate).
        //
        // What the host actually does for a bundle is in `PackageDetail`:
        //   configured ? renderSlot('plugins.bundle.config', {view:'page'},
        //                          {entryKey: pkg.name}) : null
        // `configured` is `ledger.bundles.has(pkg.name)`, and `ledger.bundles` is
        // the set of keys registered here — so the key must be the PACKAGE NAME.
        // The slot hands over `{view}` only, never `form`, so the controller is
        // taken from `configForms.get('advisor-mode')` (the Host plugin's
        // `export const name`, which is what `describe()` uses as `ns`).
        const formNs = SETTINGS_NS
        ctx.configForms.whileServed([formNs], () => ctx.slots.inject('plugins.bundle.config', () => ctx.slots.register({
          name: 'plugins.bundle.config',
          key: BUNDLE_KEY,
          order: 40,
          label: () => t('card.summary'),
          locale: NS,
          inject: () => ({
            form: ctx.configForms.get(formNs),
            loadCatalog: async () => {
              const response = await ctx.remote.session.modelCatalog()
              return response?.ok === true ? (response.value ?? null) : null
            },
          }),
        }, AdvisorCard)))
      },
    }
  },
})