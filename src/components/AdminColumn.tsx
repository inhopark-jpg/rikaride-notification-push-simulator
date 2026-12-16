import { useEffect, useRef, useState } from 'react'
import { formatPeriod } from '../domain/format'
import {
  NOTICE_TITLE_MAX,
  PLACEHOLDER_BODY,
  TYPE_LABEL,
  buildNotice,
  cityOptions,
  draftFromNotice,
  emptyDraft,
  normalizeDraft,
  placeholderTitle,
  publishError,
  routesLocked,
  routeOptions,
  selectedRouteServices,
  serviceOptions,
} from '../domain/publish'
import { AIRPORT_SHUTTLE, routesOf } from '../domain/routes'
import type { Route } from '../domain/routes'
import type { NoticeDraft, ScopeDraft } from '../domain/publish'
import type { Id, Notice, NoticeType, Scope, Service, ServiceConfig } from '../domain/types'

import { inScope } from '../domain/visibility'
import type { Evaluation } from '../domain/visibility'
import { Button, Check, Chip, Column, DateTimeInput, Empty, Group, Switch, inputClass } from './ui'

interface ScopeOption {
  id: Id
  name: string
  group?: string
}

function ScopePicker({
  unit,
  options,
  value,
  onChange,
  emptyText,
}: {
  unit: string
  options: ScopeOption[]
  value: ScopeDraft
  onChange: (value: ScopeDraft) => void
  emptyText: string
}) {
  const groups = [...new Set(options.map((o) => o.group))]
  const optionIds = options.map((o) => o.id)
  /** 차후 추가 포함이면 지금 있는 항목은 모두 대상 (개별 선택 잠금) */
  const future = value.all && value.includeFuture
  // 예전 "전체 선택(차후 미포함)" 공지를 수정할 때도 전부 체크된 목록으로 보여준다
  const checkedIds = value.all ? optionIds : value.ids
  const allChecked = optionIds.length > 0 && optionIds.every((id) => checkedIds.includes(id))
  const setIds = (ids: Id[]) => onChange({ all: false, includeFuture: false, ids })
  const toggle = (id: Id) =>
    setIds(checkedIds.includes(id) ? checkedIds.filter((i) => i !== id) : [...checkedIds, id])

  return (
    <div className="rounded-lg border border-slate-200 p-2">
      <div className="flex items-center gap-2 border-b border-slate-100 pb-1.5">
        <span className="text-[14px] font-semibold text-slate-700">발행 대상 {unit}</span>
        {!future && options.length > 0 && (
          <button
            type="button"
            className="ml-auto rounded px-1.5 py-0.5 text-[13px] font-medium text-blue-700 hover:bg-blue-50"
            onClick={() => setIds(allChecked ? [] : optionIds)}
          >
            {allChecked ? '모두 해제' : '모두 선택'}
          </button>
        )}
      </div>
      <div className="mt-1.5 space-y-1">
        {options.length === 0 && <p className="text-[14px] text-slate-400">{emptyText}</p>}
        {groups.map((group) => (
          <div key={group ?? ''} className="flex flex-wrap items-center gap-x-3 gap-y-1">
            {group && <span className="w-12 shrink-0 text-[13px] text-slate-400">{group}</span>}
            {options
              .filter((o) => o.group === group)
              .map((o) => (
                <Check
                  key={o.id}
                  label={o.name}
                  checked={future || checkedIds.includes(o.id)}
                  disabled={future}
                  onChange={() => toggle(o.id)}
                />
              ))}
          </div>
        ))}
      </div>
      {/* 대상 범위를 실제로 넓히는 옵션: 모두 선택했을 때만 보인다. 켜면 발행 이후 새로 생기는 항목까지 포함 */}
      {(future || allChecked) && (
        <Check
          className="mt-2 w-full rounded-md bg-amber-50 px-2 py-1.5 !text-[14px] !text-amber-900"
          label={`앞으로 추가되는 ${unit}도 포함`}
          checked={future}
          onChange={(on) =>
            onChange(on ? { all: true, includeFuture: true, ids: optionIds } : { all: false, includeFuture: false, ids: optionIds })
          }
        />
      )}
    </div>
  )
}

/** 노선형 서비스별 색·아이콘. 노선 선택 컨테이너와 발행 목록에서 서비스를 구분한다 */
function routeServiceStyle(id: Id) {
  return id === AIRPORT_SHUTTLE
    ? { icon: '✈', tag: 'bg-sky-100 text-sky-800', box: 'border-sky-200 bg-sky-50/40' }
    : { icon: '🚌', tag: 'bg-violet-100 text-violet-800', box: 'border-violet-200 bg-violet-50/40' }
}

function RouteServiceTag({ service }: { service: Service }) {
  const style = routeServiceStyle(service.id)
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-2 text-[13px] font-semibold leading-6 ${style.tag}`}>
      <span aria-hidden>{style.icon}</span>
      {service.name}
    </span>
  )
}

/**
 * 발행 대상 노선. 노선형 서비스(공항 셔틀, 광역 호출버스)를 고르면 나온다.
 * 서비스마다 색이 다른 묶음으로 나누고, 묶음마다 "모두 선택"을 둔다.
 * 노선은 발행 대상 도시를 하나라도 지나는 것만 보인다.
 * 노선을 고르면 발행 대상 도시와 무관하게 그 노선을 탈 수 있는 도시의 이용자에게 보이므로,
 * 발행 대상 도시 밖의 탑승 도시를 노선 옆에 알려 준다 (도시 선택은 바꾸지 않는다).
 */
function RoutePicker({
  services,
  options,
  value,
  selectedCityIds,
  cityName,
  locked,
  onChange,
}: {
  services: Service[]
  options: Route[]
  value: ScopeDraft
  /** 발행 대상 도시 (전체 선택이면 옵션 전체) */
  selectedCityIds: Id[]
  cityName: (id: Id) => string | undefined
  /** 서비스 "전체 + 차후 포함"이라 노선도 전체 + 차후 포함으로 고정 */
  locked: boolean
  onChange: (value: ScopeDraft) => void
}) {
  const optionIds = options.map((o) => o.id)
  const future = value.all && value.includeFuture
  const checkedIds = value.all ? optionIds : value.ids
  const allChecked = optionIds.length > 0 && optionIds.every((id) => checkedIds.includes(id))
  const setIds = (ids: Id[]) => onChange({ all: false, includeFuture: false, ids })
  const toggle = (id: Id) =>
    setIds(checkedIds.includes(id) ? checkedIds.filter((i) => i !== id) : [...checkedIds, id])

  return (
    <div className="rounded-lg border border-slate-200 p-2">
      <div className="flex items-center gap-2 border-b border-slate-100 pb-1.5">
        <span className="text-[14px] font-semibold text-slate-700">발행 대상 노선</span>
        <span className="text-[13px] text-slate-400">발행 대상 도시를 지나는 노선</span>
      </div>
      <div className="mt-2 space-y-2">
        {services.map((service) => {
          const routes = options.filter((r) => r.serviceId === service.id)
          const ids = routes.map((r) => r.id)
          const checkedCount = ids.filter((id) => future || checkedIds.includes(id)).length
          const groupChecked = ids.length > 0 && checkedCount === ids.length
          return (
            <section key={service.id} className={`rounded-md border p-2 ${routeServiceStyle(service.id).box}`}>
              <div className="flex items-center gap-2">
                <RouteServiceTag service={service} />
                <span className="text-[13px] text-slate-500">
                  {checkedCount}/{ids.length}
                </span>
                {!future && ids.length > 0 && (
                  <button
                    type="button"
                    className="ml-auto rounded px-1.5 py-0.5 text-[13px] font-medium text-blue-700 hover:bg-blue-50"
                    onClick={() =>
                      setIds(
                        groupChecked
                          ? checkedIds.filter((id) => !ids.includes(id))
                          : [...new Set([...checkedIds, ...ids])],
                      )
                    }
                  >
                    {groupChecked ? '모두 해제' : '모두 선택'}
                  </button>
                )}
              </div>
              <div className="mt-1.5 flex flex-col gap-1 pl-1">
                {routes.length === 0 && (
                  <p className="text-[14px] text-slate-400">발행 대상 도시를 지나는 {service.name} 노선이 없습니다.</p>
                )}
                {routes.map((r) => {
                  const extra = r.cityIds.filter((id) => !selectedCityIds.includes(id)).map(cityName)
                  return (
                    <Check
                      key={r.id}
                      label={
                        <>
                          {r.name}
                          {extra.length > 0 && (
                            <span className="text-[13px] text-slate-400">{extra.join('·')} 이용자에게도 노출</span>
                          )}
                        </>
                      }
                      checked={future || checkedIds.includes(r.id)}
                      disabled={future}
                      onChange={() => toggle(r.id)}
                    />
                  )
                })}
              </div>
            </section>
          )
        })}
      </div>
      {/* 잠겼으면(서비스 전체 + 차후 포함) 체크된 채로 비활성화 */}
      {(locked || future || allChecked) && (
        <Check
          className="mt-2 w-full rounded-md bg-amber-50 px-2 py-1.5 !text-[14px] !text-amber-900"
          label="앞으로 추가되는 노선도 포함"
          checked={locked || future}
          disabled={locked}
          onChange={(on) =>
            onChange(on ? { all: true, includeFuture: true, ids: optionIds } : { all: false, includeFuture: false, ids: optionIds })
          }
        />
      )}
    </div>
  )
}

/** 발행 scope를 배지로 나열 */
function ScopeBadges({ scope, nameOf }: { scope: Scope; nameOf: (id: Id) => string | undefined }) {
  // 차후 포함이면 "전체", 아니면 발행 시점에 대상이 된 항목 이름
  const names =
    scope.all && scope.includeFuture
      ? ['전체 (앞으로 추가 포함)']
      : scope.ids.map(nameOf).filter((n): n is string => !!n)
  return (
    <div className="flex flex-wrap gap-1">
      {names.length === 0 && <span className="leading-6 text-slate-400">(삭제된 항목)</span>}
      {names.map((name) => (
        <span key={name} className="rounded-full bg-slate-100 px-2 leading-6 text-slate-700">
          {name}
        </span>
      ))}
    </div>
  )
}

function periodStatus(notice: Notice, now: number) {
  if (now < notice.period.start) return <Chip tone="amber">게시 전</Chip>
  if (now > notice.period.end) return <Chip>게시 종료</Chip>
  return <Chip tone="green">게시 중</Chip>
}

export function AdminColumn({
  config,
  now,
  evaluations,
  onSave,
  onDelete,
  onReset,
  onPreview,
  onOpenConfig,
}: {
  config: ServiceConfig
  now: number
  evaluations: Evaluation[]
  onSave: (notice: Notice) => void
  onDelete: (id: Id) => void
  /** 발행된 공지를 모두 지운다 */
  onReset: () => void
  /** 작성 중인 공지. 발행 전에도 이용자 앱 표출 결과에 바로 반영된다 (양식을 닫으면 null) */
  onPreview: (notice: Notice | null) => void
  /** 서비스 설정 대화상자 열기 */
  onOpenConfig: () => void
}) {
  const [rawDraft, setRawDraft] = useState<NoticeDraft>(() => emptyDraft(now))
  const [editing, setEditing] = useState<Notice | null>(null)
  // 미리보기와 발행 공지가 같은 id를 쓰도록 미리 정해 둔다 (읽음·닫기 상태가 이어짐)
  const [draftId, setDraftId] = useState(() => crypto.randomUUID())
  /** 공지 발행 양식이 열려 있는지 ("+ 공지 발행" 또는 "수정"으로 연다) */
  const [formOpen, setFormOpen] = useState(false)
  const formRef = useRef<HTMLDivElement>(null)
  /** 국가 설정: 공지를 발행할 국가. 공지 1건은 국가 1개에만 발행한다 (여러 국가는 국가를 바꿔 따로 발행). */
  const [serverId, setServerId] = useState<Id | null>(null)
  const server = config.countries.find((c) => c.id === serverId) ?? config.countries[0]

  // 국가 scope는 국가 설정 하나로 고정. 상위 scope나 구성이 바뀌면 하위 선택이 정리되도록 매 렌더마다 정규화한다
  const draft = normalizeDraft(
    { ...rawDraft, countries: { all: false, includeFuture: false, ids: server ? [server.id] : [] } },
    config,
  )
  const update = (patch: Partial<NoticeDraft>) => setRawDraft({ ...draft, ...patch })

  const countryName = (id: Id) => config.countries.find((c) => c.id === id)?.name
  const cityName = (id: Id) => config.cities.find((c) => c.id === id)?.name
  const serviceName = (id: Id) => config.services.find((s) => s.id === id)?.name
  const allRoutes = routesOf(config)
  const routeName = (id: Id) => {
    const route = allRoutes.find((r) => r.id === id)
    return route && `${serviceName(route.serviceId) ?? ''} · ${route.name}`
  }

  const cityOpts = cityOptions(config, draft.countries)
  const serviceOpts = serviceOptions(config, draft.countries, draft.cities)
  const routeServices = selectedRouteServices(config, draft)
  const routeOpts = routeOptions(config, draft.countries, draft.cities, draft.services)
  // 차후 추가까지 포함한 전체 선택이면 어떤 사용자에게든 서비스 전체 공지
  const serviceWide = draft.services.all && draft.services.includeFuture
  const error = server ? publishError(draft, config) : '"서비스 설정 변경"에서 국가를 먼저 추가하세요'
  /** 설정한 국가에 발행된 공지만 목록에 보여준다 */
  const serverEvaluations = server ? evaluations.filter((e) => inScope(e.notice.countries, server.id)) : []
  // 제목을 비우면 기본 제목이 쓰이므로 그 길이로 센다
  const titleLength = [...(draft.title.trim() || placeholderTitle(draft.type))].length
  const titleTooLong = titleLength > NOTICE_TITLE_MAX
  const hasCountries = !!server
  const hasCities = draft.cities.all || draft.cities.ids.length > 0

  const preview = buildNotice(draft, config, {
    id: editing?.id ?? draftId,
    publishedAt: editing?.publishedAt ?? now,
  })
  // 양식이 열려 있을 때만 작성 중인 공지를 미리 보여준다
  const previewKey = formOpen ? JSON.stringify(preview) : ''
  useEffect(() => {
    onPreview(previewKey ? (JSON.parse(previewKey) as Notice) : null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [previewKey])

  // 양식을 열면(또는 다른 공지를 수정하면) 목록 아래의 양식이 보이도록 스크롤
  useEffect(() => {
    if (formOpen) formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }, [formOpen, editing])

  const submit = () => {
    if (error) return
    onSave({ ...preview, publishedAt: editing?.publishedAt ?? Date.now() })
    closeForm()
  }

  const openNew = () => {
    setEditing(null)
    setDraftId(crypto.randomUUID())
    setRawDraft(emptyDraft(now))
    setFormOpen(true)
  }

  const startEdit = (notice: Notice) => {
    setEditing(notice)
    setRawDraft(draftFromNotice(notice))
    setFormOpen(true)
  }

  const closeForm = () => {
    setEditing(null)
    setFormOpen(false)
  }

  return (
    <Column
      step={1}
      title="어드민 공지 발행"
      hint="국가마다 공지를 발행하고 발행 대상 설정을 바꿔 비교"
      onReset={() => {
        closeForm()
        onReset()
      }}
      actions={
        <Button variant="inverse" onClick={onOpenConfig}>
          서비스 설정 변경
        </Button>
      }
      toolbar={
        <label className="flex items-center gap-3">
          <span className="shrink-0 text-[17px] font-bold text-slate-900">어드민 국가 설정</span>
          <select
            className="h-11 w-full max-w-[280px] rounded-lg border-2 border-slate-300 bg-white px-3 text-[17px] font-semibold text-slate-900 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100 disabled:bg-slate-100 disabled:text-slate-400"
            value={server?.id ?? ''}
            disabled={!server}
            onChange={(e) => {
              // 다른 국가로 바꾸면 수정 중이던 공지는 취소한다
              if (editing) closeForm()
              setServerId(e.target.value)
            }}
          >
            {!server && <option value="">국가 없음</option>}
            {config.countries.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
      }
    >
      <Group title={`${server ? `${server.name}에 ` : ''}발행된 공지 (${serverEvaluations.length})`}>
        {serverEvaluations.length === 0 && <Empty>아직 발행된 공지가 없습니다.</Empty>}
        {serverEvaluations.map((evaluation) => {
          const { notice } = evaluation
          return (
            <article
              key={notice.id}
              className={`space-y-1 rounded-lg border p-2 ${
                editing?.id === notice.id ? 'border-blue-400 bg-blue-50' : 'border-slate-200 bg-white'
              }`}
            >
              <div className="flex items-start gap-2">
                <p className="min-w-0 flex-1 text-[15px] font-medium leading-6 text-slate-900">{notice.title}</p>
                <span className="shrink-0">{periodStatus(notice, now)}</span>
              </div>
              <dl className="grid grid-cols-[auto_1fr] items-start gap-x-2 gap-y-1 text-[13px] leading-5 text-slate-600">
                <dt className="leading-6 text-slate-400">유형</dt>
                <dd className="flex flex-wrap gap-1">
                  <Chip tone={notice.type === 'app' ? 'blue' : 'teal'}>{TYPE_LABEL[notice.type]}</Chip>
                  {notice.important && <Chip tone="red">중요</Chip>}
                </dd>
                <dt className="text-slate-400">기간</dt>
                <dd>{formatPeriod(notice.period)}</dd>
                <dt className="leading-6 text-slate-400">국가</dt>
                <dd>
                  <ScopeBadges scope={notice.countries} nameOf={countryName} />
                </dd>
                {notice.cities && (
                  <>
                    <dt className="leading-6 text-slate-400">도시</dt>
                    <dd>
                      <ScopeBadges scope={notice.cities} nameOf={cityName} />
                    </dd>
                  </>
                )}
                {notice.services && (
                  <>
                    <dt className="leading-6 text-slate-400">서비스</dt>
                    <dd>
                      <ScopeBadges scope={notice.services} nameOf={serviceName} />
                    </dd>
                  </>
                )}
                {notice.routes && (notice.routes.all || notice.routes.ids.length > 0) && (
                  <>
                    <dt className="leading-6 text-slate-400">노선</dt>
                    <dd>
                      <ScopeBadges scope={notice.routes} nameOf={routeName} />
                    </dd>
                  </>
                )}
              </dl>
              <div className="flex justify-end gap-1">
                <Button variant="ghost" onClick={() => startEdit(notice)}>
                  수정
                </Button>
                <Button
                  variant="danger"
                  onClick={() => {
                    if (editing?.id === notice.id) closeForm()
                    onDelete(notice.id)
                  }}
                >
                  삭제
                </Button>
              </div>
            </article>
          )
        })}
      </Group>

      {formOpen ? (
        <div ref={formRef} className="space-y-3 rounded-xl border-2 border-blue-200 bg-white p-3">
            <header className="-mx-3 -mt-3 flex items-center gap-2 rounded-t-[10px] bg-blue-50 px-3 py-2.5">
              <h3 className="flex-1 text-[16px] font-bold text-blue-900">{editing ? '공지 수정' : '새 공지 발행'}</h3>
              <Button variant="ghost" onClick={closeForm}>
                닫기
              </Button>
            </header>
            {editing && (
              <p className="text-[13px] leading-5 text-slate-500">
                "{editing.title}" 수정 중. 저장하면 scope 스냅샷이 현재 구성 기준으로 다시 만들어집니다.
              </p>
            )}

            <Group title="공지 유형">
              <div className="grid grid-cols-2 gap-1 rounded-lg bg-slate-100 p-1">
                {(['app', 'mobility'] as NoticeType[]).map((type) => (
                  <button
                    key={type}
                    type="button"
                    className={`rounded-md py-1.5 text-[15px] font-medium ${
                      draft.type === type
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-500 hover:text-slate-800'
                    }`}
                    onClick={() => update({ type })}
                  >
                    {TYPE_LABEL[type]}
                  </button>
                ))}
              </div>
            </Group>

            <Group title="게시 기간">
              <div className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-2 gap-y-1">
                <span className="text-[14px] text-slate-500">시작</span>
                <DateTimeInput value={draft.start} onChange={(start) => update({ start })} />
                <span className="text-[14px] text-slate-500">종료</span>
                <DateTimeInput value={draft.end} onChange={(end) => update({ end })} />
              </div>
            </Group>

            <div role="separator" className="-mx-3 h-px bg-slate-200" />

            <Group title="제목 · 본문 (선택)">
              <div>
                <input
                  className={`${inputClass} ${titleTooLong ? '!border-amber-500' : ''}`}
                  value={draft.title}
                  placeholder={placeholderTitle(draft.type)}
                  onChange={(e) => update({ title: e.target.value })}
                />
                <p className={`mt-1 text-right text-[13px] ${titleTooLong ? 'text-amber-700' : 'text-slate-400'}`}>
                  {titleTooLong && '앱에서는 2줄까지만 보여 잘릴 수 있어요 · '}
                  {titleLength}/{NOTICE_TITLE_MAX}자 권장
                </p>
              </div>
              <textarea
                className={`${inputClass} resize-none`}
                rows={2}
                value={draft.body}
                placeholder={PLACEHOLDER_BODY}
                onChange={(e) => update({ body: e.target.value })}
              />
            </Group>

            <div className="rounded-lg border border-slate-200 p-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[15px] font-semibold text-slate-800">중요 공지</span>
                <Switch
                  label="중요 공지"
                  checked={draft.important}
                  onChange={(important) => update({ important })}
                />
              </div>
              <p className="mt-1 text-[13px] leading-5 text-slate-500">
                {draft.type === 'app'
                  ? '대상 국가 사용자에게 앱 실행 시 또는 앱 사용 중 팝업과 푸시 알림으로 표시됩니다.'
                  : '대상 서비스를 예약했거나 이용 중이고, 그 기간이 게시 기간과 겹치는 사용자에게 앱 실행 시 또는 앱 사용 중 팝업과 푸시 알림으로 표시됩니다.'}
              </p>
            </div>

            <div role="separator" className="-mx-3 h-px bg-slate-200" />

            {draft.type === 'mobility' && hasCountries && (
              <>
                <ScopePicker
                  unit="도시"
                  options={cityOpts}
                  value={draft.cities}
                  onChange={(cities) => update({ cities })}
                  emptyText={`${server?.name ?? ''}에 도시가 없습니다.`}
                />
                {hasCities && (
                  <ScopePicker
                    unit="서비스"
                    options={serviceOpts}
                    value={draft.services}
                    onChange={(services) => update({ services })}
                    emptyText="선택한 도시에서 제공되는 서비스가 없습니다."
                  />
                )}
                {hasCities && routeServices.length > 0 && (
                  <RoutePicker
                    services={routeServices}
                    options={routeOpts}
                    value={draft.routes}
                    selectedCityIds={draft.cities.all ? cityOpts.map((c) => c.id) : draft.cities.ids}
                    cityName={cityName}
                    locked={routesLocked(draft)}
                    onChange={(routes) => update({ routes })}
                  />
                )}
                {hasCities && (draft.services.all || draft.services.ids.length > 0) && (
                  <p
                    className={`rounded-md px-2 py-1.5 text-[14px] leading-5 ${
                      serviceWide ? 'bg-teal-50 text-teal-800' : 'bg-blue-50 text-blue-800'
                    }`}
                  >
                    {serviceWide
                      ? '"서비스 전체" 공지 → Ride 탭에 노출 (서비스 랜딩에는 중복 표시하지 않음)'
                      : '각 서비스 랜딩에 노출. 사용자가 선택한 도시에서 이용 가능한 서비스를 모두 포함하면 랜딩 대신 Ride 탭에 노출 (공항 셔틀·광역 호출버스는 그 도시의 노선까지 모두 포함해야 함). 전담 기사는 랜딩이 없어 Ride 탭에 노출'}
                  </p>
                )}
              </>
            )}

            <div className="flex items-center gap-2">
              <Button variant="primary" size="lg" className="flex-1" disabled={!!error} onClick={submit}>
                {editing ? '수정 저장' : '발행'}
              </Button>
              <Button size="lg" onClick={closeForm}>
                취소
              </Button>
            </div>
            {/* 발행 버튼이 비활성인 이유 */}
            {error && <p className="text-[14px] text-slate-500">{error}</p>}
        </div>
      ) : (
        <Button variant="primary" size="lg" className="w-full" disabled={!server} onClick={openNew}>
          + 공지 발행
        </Button>
      )}
    </Column>
  )
}
