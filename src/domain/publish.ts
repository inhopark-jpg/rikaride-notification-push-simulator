/**
 * 어드민 발행 폼(draft) → 공지(Notice) 변환과 scope 계층 의존 계산. 순수 함수만 둔다.
 */
import { ROUTE_SERVICE_IDS, routesOf } from './routes'
import type { Route } from './routes'
import type { City, Id, Notice, NoticeType, Scope, Service, ServiceConfig } from './types'

export interface ScopeDraft {
  all: boolean
  includeFuture: boolean
  ids: Id[]
}

export interface NoticeDraft {
  type: NoticeType
  title: string
  body: string
  important: boolean
  start: number
  end: number
  countries: ScopeDraft
  cities: ScopeDraft
  services: ScopeDraft
  /** 노선형 서비스(공항 셔틀, 광역 호출버스)를 고른 경우만 */
  routes: ScopeDraft
}

export const TYPE_LABEL: Record<NoticeType, string> = {
  app: '앱 공지',
  mobility: '이동 서비스 공지',
}

export const PLACEHOLDER_BODY = '시범 발행된 공지입니다. 본문을 입력하지 않아 기본 문구가 표시됩니다.'
export const placeholderTitle = (type: NoticeType) => `[시범] ${TYPE_LABEL[type]}`

const DAY = 24 * 60 * 60 * 1000
const emptyScope = (): ScopeDraft => ({ all: false, includeFuture: false, ids: [] })

export function emptyDraft(now: number, type: NoticeType = 'app'): NoticeDraft {
  return {
    type,
    title: '',
    body: '',
    important: false,
    start: now,
    end: now + 7 * DAY,
    countries: emptyScope(),
    cities: emptyScope(),
    services: emptyScope(),
    routes: emptyScope(),
  }
}

/** 국가 선택에 따라 좁혀진 도시 옵션 */
export function cityOptions(config: ServiceConfig, countries: ScopeDraft): City[] {
  return config.cities.filter((c) => countries.all || countries.ids.includes(c.countryId))
}

/** 도시 선택에 따라 좁혀진 서비스 옵션 (선택된 도시들에서 실제 제공되는 서비스) */
export function serviceOptions(
  config: ServiceConfig,
  countries: ScopeDraft,
  cities: ScopeDraft,
): Service[] {
  const offered = new Set(
    cityOptions(config, countries)
      .filter((c) => cities.all || cities.ids.includes(c.id))
      .flatMap((c) => c.serviceIds),
  )
  return config.services.filter((s) => offered.has(s.id))
}

/** 선택된 서비스 id (전체 선택이면 지금 옵션 전체) */
function selectedServiceIds(config: ServiceConfig, countries: ScopeDraft, cities: ScopeDraft, services: ScopeDraft): Id[] {
  return services.all ? serviceOptions(config, countries, cities).map((s) => s.id) : services.ids
}

/**
 * 서비스·도시 선택에 따라 좁혀진 노선 옵션.
 * 선택한 노선형 서비스의 노선 중, 선택한 도시를 하나라도 지나는 노선 (예: 인천만 골라도 "인천 ↔ 서울")
 */
export function routeOptions(
  config: ServiceConfig,
  countries: ScopeDraft,
  cities: ScopeDraft,
  services: ScopeDraft,
): Route[] {
  const cityIds = new Set(
    cityOptions(config, countries)
      .filter((c) => cities.all || cities.ids.includes(c.id))
      .map((c) => c.id),
  )
  const serviceIds = selectedServiceIds(config, countries, cities, services)
  return routesOf(config).filter(
    (r) => serviceIds.includes(r.serviceId) && r.cityIds.some((id) => cityIds.has(id)),
  )
}

/** 선택한 서비스 중 노선형 서비스 (노선 선택 컨테이너를 보여줄지) */
export function selectedRouteServices(config: ServiceConfig, draft: NoticeDraft): Service[] {
  const ids = selectedServiceIds(config, draft.countries, draft.cities, draft.services)
  return ROUTE_SERVICE_IDS.filter((id) => ids.includes(id)).flatMap(
    (id) => config.services.find((s) => s.id === id) ?? [],
  )
}

/** 서비스가 "전체 + 차후 포함"이라 노선 선택이 "전체 + 차후 포함"으로 잠겼는지 */
export function routesLocked(draft: Pick<NoticeDraft, 'services'>): boolean {
  return draft.services.all && draft.services.includeFuture
}

/** 상위 scope나 구성이 바뀌어 더는 선택할 수 없는 항목을 하위 scope에서 제거한다 */
export function normalizeDraft(draft: NoticeDraft, config: ServiceConfig): NoticeDraft {
  const keep = (scope: ScopeDraft, optionIds: Id[]): ScopeDraft => ({
    ...scope,
    includeFuture: scope.all && scope.includeFuture,
    ids: scope.ids.filter((id) => optionIds.includes(id)),
  })
  const countries = keep(
    draft.countries,
    config.countries.map((c) => c.id),
  )
  const cities = keep(
    draft.cities,
    cityOptions(config, countries).map((c) => c.id),
  )
  const services = keep(
    draft.services,
    serviceOptions(config, countries, cities).map((s) => s.id),
  )
  const routeIds = routeOptions(config, countries, cities, services).map((r) => r.id)
  // 서비스를 "전체 + 차후 포함"으로 고르면 노선도 "전체 + 차후 포함"으로 잠근다 (서비스 전체 공지는 모든 노선에)
  const routes = routesLocked({ ...draft, services })
    ? { all: true, includeFuture: true, ids: routeIds }
    : keep(draft.routes ?? emptyScope(), routeIds)
  return { ...draft, countries, cities, services, routes }
}

/** 발행할 수 없으면 이유를, 가능하면 null을 반환 */
export function publishError(draft: NoticeDraft, config: ServiceConfig): string | null {
  const empty = (s: ScopeDraft) => !s.all && s.ids.length === 0
  if (draft.end < draft.start) return '게시 종료가 시작보다 빠릅니다'
  if (empty(draft.countries)) return '발행 대상 국가를 선택하세요'
  if (draft.type === 'mobility') {
    if (empty(draft.cities)) return '발행 대상 도시를 선택하세요'
    if (empty(draft.services)) return '발행 대상 서비스를 선택하세요'
    // 노선형 서비스마다 노선을 하나 이상 골라야 한다 (그 서비스의 노선이 있을 때)
    const options = routeOptions(config, draft.countries, draft.cities, draft.services)
    // 노선이 전체 + 차후 포함으로 잠겼으면 고를 필요가 없다
    if (routesLocked(draft)) return null
    for (const service of selectedRouteServices(config, draft)) {
      const ids = options.filter((r) => r.serviceId === service.id).map((r) => r.id)
      if (ids.length > 0 && !draft.routes.all && !ids.some((id) => draft.routes.ids.includes(id))) {
        return `발행 대상 ${service.name} 노선을 선택하세요`
      }
    }
  }
  return null
}

/**
 * draft를 발행한다. "전체 선택"이면 그 시점의 옵션 전체를 스냅샷으로 저장하고,
 * "차후 포함" 플래그는 별도로 보존한다.
 */
export function buildNotice(
  rawDraft: NoticeDraft,
  config: ServiceConfig,
  meta: { id: Id; publishedAt: number },
): Notice {
  const draft = normalizeDraft(rawDraft, config)
  const snapshot = (scope: ScopeDraft, optionIds: Id[]): Scope => ({
    all: scope.all,
    includeFuture: scope.all && scope.includeFuture,
    ids: scope.all ? optionIds : scope.ids,
  })

  const notice: Notice = {
    ...meta,
    type: draft.type,
    title: draft.title.trim() || placeholderTitle(draft.type),
    body: draft.body.trim() || PLACEHOLDER_BODY,
    important: draft.important,
    period: { start: draft.start, end: draft.end },
    countries: snapshot(
      draft.countries,
      config.countries.map((c) => c.id),
    ),
  }
  if (draft.type === 'mobility') {
    const svcOptions = serviceOptions(config, draft.countries, draft.cities)
    notice.cities = snapshot(
      draft.cities,
      cityOptions(config, draft.countries).map((c) => c.id),
    )
    notice.services = snapshot(
      draft.services,
      svcOptions.map((s) => s.id),
    )
    // 노선도 도시·서비스처럼 고른 노선에만 보인다. 아무것도 고르지 않으면 어느 노선에도 보이지 않는다
    if (selectedRouteServices(config, draft).length > 0) {
      notice.routes = snapshot(
        draft.routes,
        routeOptions(config, draft.countries, draft.cities, draft.services).map((r) => r.id),
      )
    }
  }
  return notice
}

/** 발행된 공지를 다시 폼에 불러온다 (수정용) */
export function draftFromNotice(notice: Notice): NoticeDraft {
  const toDraft = (scope?: Scope): ScopeDraft =>
    scope ? { all: scope.all, includeFuture: scope.includeFuture, ids: [...scope.ids] } : emptyScope()
  return {
    type: notice.type,
    title: notice.title === placeholderTitle(notice.type) ? '' : notice.title,
    body: notice.body === PLACEHOLDER_BODY ? '' : notice.body,
    important: notice.important,
    start: notice.period.start,
    end: notice.period.end,
    countries: toDraft(notice.countries),
    cities: toDraft(notice.cities),
    services: toDraft(notice.services),
    routes: toDraft(notice.routes),
  }
}

/**
 * 앱 공지 카드 제목 권장 최대 글자 수.
 * 카드 제목은 2줄까지 보이고, 여러 장일 때 카드 폭(296px)에서 18px 한글이 한 줄에 약 11자 들어간다.
 * 단어 단위 줄바꿈 여유를 빼고 2줄 ≈ 20자.
 */
export const NOTICE_TITLE_MAX = 20

/** 발행 목록에 보여줄 scope 요약. 예: "전체 (발행 시점 3개) + 차후 포함" */
export function scopeSummary(scope: Scope, nameOf: (id: Id) => string | undefined): string {
  const names = scope.ids.map(nameOf).filter((n): n is string => !!n)
  if (!scope.all) return names.join(', ') || '(삭제된 항목)'
  return `전체 (발행 시점 ${scope.ids.length}개)${scope.includeFuture ? ' + 차후 포함' : ''}`
}
