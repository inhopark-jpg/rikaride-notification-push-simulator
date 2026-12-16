/**
 * 공지 노출 판정 로직. UI와 무관한 순수 함수만 둔다.
 * 규칙 요약은 README의 "판정 규칙 요약표"와 1:1로 대응한다.
 */
import { hasLanding } from './config'
import { ROUTE_SERVICE_IDS, routesOf } from './routes'
import type { Route } from './routes'
import type {
  City,
  Id,
  Notice,
  Period,
  Reservation,
  Scope,
  Service,
  ServiceConfig,
  UserState,
} from './types'

export type Surface = 'guide' | 'ride' | 'landing' | 'notification'

export interface Placement {
  surface: Surface
  /** surface가 landing일 때 어느 서비스 랜딩인지 */
  serviceId?: Id
  /** surface가 landing일 때 어느 도시 지도에서 보이는지 (사용자 선택 도시 중 해당 서비스 제공 도시) */
  cityIds?: Id[]
  /** "왜 여기에 보이는가" */
  reason: string
}

export interface CheckItem {
  label: string
  ok: boolean
  detail?: string
}

export interface PopupJudgement {
  show: boolean
  /** 푸시 알림 대상: 팝업 조건 중 읽음·"다시 보지 않기"를 뺀 나머지를 충족 (OS 알림이라 앱 안 동작과 무관) */
  push: boolean
  reason: string
  checklist: CheckItem[]
}

export interface Evaluation {
  notice: Notice
  placements: Placement[]
  /** 통과한 조건들 (툴팁용) */
  trace: string[]
  /** 어느 화면에도 보이지 않을 때의 이유 */
  hiddenReasons: string[]
  /** 알림 센터 list item 배지 */
  badges: { cities: string[]; services: string[] }
  /** 중요 공지가 아니면 null */
  popup: PopupJudgement | null
}

export interface Card {
  notice: Notice
  reason: string
  trace: string[]
}

export interface NotificationEntry extends Card {
  badges: { cities: string[]; services: string[] }
  read: boolean
}

/** 랜딩 지도 위 "○○ 보기" 버튼 하나 (도시 또는 노선) */
export interface LandingPlace {
  id: Id
  name: string
  cards: Card[]
}

export interface AppView {
  /** Ride 탭에 표시되는 서비스 CTA (사용자가 선택한 도시에서 이용 가능한 서비스) */
  ctaServices: Service[]
  guide: Card[]
  ride: Card[]
  /**
   * 서비스 랜딩. 같은 서비스라도 지도에 보이는 곳(place)마다 공지가 다르다.
   * 일반 서비스는 도시, 노선형 서비스(공항 셔틀·광역 호출버스)는 선택한 도시를 지나는 노선.
   */
  landings: { service: Service; places: LandingPlace[] }[]
  notifications: NotificationEntry[]
  /** 팝업으로 뜨는 중요 공지 */
  popups: Evaluation[]
  /** 잠금화면 푸시 알림으로 보이는 중요 공지 */
  pushes: Evaluation[]
  /** 중요 공지이지만 팝업 조건을 충족하지 못한 공지 */
  popupMisses: Evaluation[]
  /** Guide/Ride/랜딩/알림 센터 어디에도 보이지 않는 공지 */
  hidden: Evaluation[]
  evaluations: Evaluation[]
}

// ── 기본 판정 ──────────────────────────────────────────────

/** "전체 + 차후 포함"이면 무엇이든 포함, 아니면 발행 시점 스냅샷에 있는 것만 포함 */
export function inScope(scope: Scope, id: Id): boolean {
  return (scope.all && scope.includeFuture) || scope.ids.includes(id)
}

export function inPeriod(period: Period, now: number): boolean {
  return period.start <= now && now <= period.end
}

export function periodsOverlap(a: Period, b: Period): boolean {
  return a.start <= b.end && b.start <= a.end
}

const byKo = (a: string, b: string) => a.localeCompare(b, 'ko')
const join = (names: string[]) => names.join(', ')
const unionByKo = (a: string[], b: string[]) => [...new Set([...a, ...b])].sort(byKo)

/**
 * 이동 서비스 공지가 이 도시의 이 서비스에 적용되는지.
 * 노선형 서비스는 도시 scope에 없어도, 고른 노선을 그 도시에서 탈 수 있으면 적용된다.
 * (서울만 골라 발행한 "서울 ↔ 화성" 노선 공지는 화성만 고른 이용자에게도 보인다)
 * 노선이 아닌 서비스는 도시 scope만 본다: 노선 때문에 다른 서비스의 대상 도시가 넓어지지 않는다.
 */
function coversCity(notice: Notice, routes: Route[], cityId: Id, serviceId: Id): boolean {
  if (!inScope(notice.services!, serviceId)) return false
  // 노선형 서비스: 이 도시에서 탈 수 있는 노선이 있으면 노선으로만 판정한다. 도시 scope에 있어도
  // 고른 노선을 이 도시에서 탈 수 없으면 대상이 아니다 (서울 → 용인 공지는 도시 scope에 용인이 있어도 용인 이용자 제외)
  const boardable = routes.filter((r) => r.serviceId === serviceId && r.cityIds.includes(cityId))
  if (notice.routes && boardable.length > 0) return boardable.some((r) => inScope(notice.routes!, r.id))
  return inScope(notice.cities!, cityId)
}

/** 도시 scope 밖이지만 이 도시에서 탈 수 있는, 공지가 고른 노선 */
function routeVia(notice: Notice, routes: Route[], cityId: Id, serviceId: Id): Route | undefined {
  if (!notice.routes || inScope(notice.cities!, cityId)) return undefined
  return routes.find(
    (r) => r.serviceId === serviceId && r.cityIds.includes(cityId) && inScope(notice.routes!, r.id),
  )
}

/**
 * 이동 서비스 공지의 예약/이용 기준. 국가 설정과 선택한 도시는 보지 않는다.
 * 서비스 → 예약 도시 → 기간 → 이용 종료 여부 순으로 좁히며, 팝업 체크리스트를 위해 단계별 결과를 돌려준다.
 */
function matchReservations(notice: Notice, routes: Route[], user: UserState) {
  const targeted = user.reservations.filter((r) => inScope(notice.services!, r.serviceId))
  const inCity = targeted.filter((r) => coversCity(notice, routes, r.cityId, r.serviceId))
  const overlapping = inCity.filter((r) => periodsOverlap(r, notice.period))
  const active = overlapping.filter((r) => r.end >= user.now)
  return { targeted, inCity, overlapping, active }
}

/** 중요 공지 우선, 그다음 게시 시작 최신순, 같으면 나중에 발행한 것 먼저 */
export function compareNotices(a: Notice, b: Notice): number {
  if (a.important !== b.important) return a.important ? -1 : 1
  if (a.period.start !== b.period.start) return b.period.start - a.period.start
  return b.publishedAt - a.publishedAt
}

/**
 * 구성이 바뀌어 더는 유효하지 않은 국가/도시/예약을 사용자 상태에서 걸러낸다.
 * 앱 국가는 미설정일 수 없다: 없거나 사라졌으면 서비스 운영 국가 중 맨 위 국가로 정한다.
 */
export function sanitizeUser(user: UserState, config: ServiceConfig): UserState {
  const countryId = config.countries.some((c) => c.id === user.countryId)
    ? user.countryId
    : (config.countries[0]?.id ?? null)
  const cityIds = user.cityIds.filter((id) =>
    config.cities.some((c) => c.id === id && c.countryId === countryId),
  )
  const reservations = user.reservations.filter(
    (r) =>
      config.cities.some((c) => c.id === r.cityId) &&
      config.services.some((s) => s.id === r.serviceId),
  )
  return { ...user, countryId, cityIds, reservations }
}

/** 사용자가 선택한 도시에서 이용 가능한 서비스 (Ride 탭 CTA) */
export function availableServices(config: ServiceConfig, user: UserState): Service[] {
  const offered = new Set(
    config.cities
      .filter((c) => c.countryId === user.countryId && user.cityIds.includes(c.id))
      .flatMap((c) => c.serviceIds),
  )
  return config.services.filter((s) => offered.has(s.id))
}

/**
 * 이 사용자에게 "서비스 전체" 공지인지 (→ Ride 탭).
 * 기준은 사용자 앱이다: 사용자가 선택한 도시들에서 이용 가능한 서비스(Ride 탭 서비스 버튼)를
 * 서비스 scope가 전부 포함하면 true. 공지 대상 도시 하나에 서비스가 몇 개인지는 보지 않는다.
 * 예) 인천(호출버스만 제공) + 호출버스 공지: 인천만 선택한 사용자 → Ride 탭,
 *     인천·제주(광역 호출버스도 제공)를 선택한 사용자 → 호출버스 랜딩
 */
export function isServiceWide(notice: Notice, config: ServiceConfig, user: UserState): boolean {
  if (!notice.services) return false
  const available = availableServices(config, user)
  return available.length > 0 && uncoveredServices(notice, config, user).length === 0
}

/**
 * 사용자가 선택한 도시에서 이용 가능하지만 공지가 전부 덮지 못한 서비스.
 * 노선형 서비스(공항 셔틀·광역 호출버스)는 서비스를 골라도, 선택한 도시에서 탈 수 있는 노선을
 * 모두 골라야 덮은 것으로 본다. 일부 노선만 고른 공지는 다른 노선 이용자에게 맞지 않으므로 Ride 탭에 올리지 않는다.
 */
export function uncoveredServices(notice: Notice, config: ServiceConfig, user: UserState): Service[] {
  const userCities = config.cities.filter((c) => c.countryId === user.countryId && user.cityIds.includes(c.id))
  const routes = routesOf(config)
  return availableServices(config, user).filter((s) => {
    if (!inScope(notice.services!, s.id)) return true
    if (!ROUTE_SERVICE_IDS.includes(s.id) || !notice.routes) return false
    return routes.some(
      (r) =>
        r.serviceId === s.id &&
        r.cityIds.some((id) => userCities.some((c) => c.id === id && c.serviceIds.includes(s.id))) &&
        !inScope(notice.routes!, r.id),
    )
  })
}

// ── 공지 1건 판정 ──────────────────────────────────────────

export function evaluateNotice(notice: Notice, config: ServiceConfig, user: UserState): Evaluation {
  const trace: string[] = []
  const hiddenReasons: string[] = []
  const placements: Placement[] = []
  const badges = { cities: [] as string[], services: [] as string[] }

  // 1. 게시 기간
  const periodOk = inPeriod(notice.period, user.now)
  if (periodOk) trace.push('게시 기간 내')
  else hiddenReasons.push(user.now < notice.period.start ? '게시 기간 시작 전' : '게시 기간 종료')

  // 2. 국가
  const country = config.countries.find((c) => c.id === user.countryId)
  const countryOk = !!country && inScope(notice.countries, country.id)
  if (!country) hiddenReasons.push('사용자 앱 국가 미설정')
  else if (!countryOk) hiddenReasons.push(`사용자 앱 국가(${country.name})가 국가 scope에 없음`)
  else trace.push(`앱 국가(${country.name})가 국가 scope에 포함`)

  if (notice.type === 'app') {
    if (periodOk && countryOk) {
      trace.push('앱 공지는 도시 선택과 무관')
      placements.push(
        { surface: 'guide', reason: '앱 공지 → Guide 탭' },
        { surface: 'notification', reason: '유효한 앱 공지 → 알림 센터' },
      )
    }
  } else {
    const cityScope = notice.cities!
    const serviceScope = notice.services!
    const userCities = config.cities.filter(
      (c) => c.countryId === user.countryId && user.cityIds.includes(c.id),
    )
    let matchedServices: Service[] = []
    /** 선택한 도시 중 공지 대상 서비스를 실제 제공하는 도시 */
    let servedCities: City[] = []
    const serviceWide = isServiceWide(notice, config, user)
    const routes = routesOf(config)
    const covers = (c: City, serviceId: Id) => coversCity(notice, routes, c.id, serviceId)

    // 3. 도시, 4. 서비스 — 국가가 맞을 때만 의미가 있다
    if (countryOk) {
      // 도시 scope에 있거나, 공지가 고른 노선을 탈 수 있는 도시
      const matchedCities = userCities.filter(
        (c) => inScope(cityScope, c.id) || c.serviceIds.some((id) => covers(c, id)),
      )
      if (userCities.length === 0) {
        hiddenReasons.push('사용자가 도시를 선택하지 않음 (이동 서비스 공지는 도시 선택 필요)')
      } else if (matchedCities.length === 0) {
        hiddenReasons.push(
          `선택한 도시(${join(userCities.map((c) => c.name))})가 도시 scope에 없음`,
        )
      } else {
        const cityNames = matchedCities.map((c) => c.name).sort(byKo)
        const inCityScope = matchedCities.filter((c) => inScope(cityScope, c.id))
        if (inCityScope.length > 0) {
          trace.push(`선택한 도시 중 ${join(inCityScope.map((c) => c.name).sort(byKo))}이(가) 도시 scope에 포함`)
        }
        for (const c of matchedCities) {
          const route = c.serviceIds.map((id) => routeVia(notice, routes, c.id, id)).find(Boolean)
          if (route) trace.push(`${c.name}은(는) 선택한 노선(${route.name})을 탈 수 있어 포함`)
        }
        // 도시마다 따로 본다: 공지 대상 서비스를 실제로 제공하는 도시만 공지 대상이다.
        // (인천·서울 + 공항 셔틀 공지라도, 공항 셔틀이 없는 서울은 대상이 아님)
        servedCities = matchedCities.filter((c) => c.serviceIds.some((id) => covers(c, id)))
        const offered = new Set(servedCities.flatMap((c) => c.serviceIds.filter((id) => covers(c, id))))
        matchedServices = config.services.filter((s) => offered.has(s.id))
        // 서비스는 제공하지만 고른 노선을 이 도시들에서 탈 수 없는 경우
        const noRoute = matchedCities.some((c) =>
          c.serviceIds.some((id) => inScope(serviceScope, id) && ROUTE_SERVICE_IDS.includes(id)),
        )
        if (matchedServices.length === 0 && noRoute) {
          hiddenReasons.push(`선택한 도시(${join(cityNames)})에서 탈 수 있는 대상 노선이 없음`)
        } else if (matchedServices.length === 0) {
          hiddenReasons.push(`선택한 도시(${join(cityNames)})에 해당 서비스 미제공`)
        } else {
          const servedNames = servedCities.map((c) => c.name).sort(byKo)
          const unserved = cityNames.filter((name) => !servedNames.includes(name))
          if (unserved.length > 0) {
            trace.push(`${join(unserved)}에는 대상 서비스가 없어 제외`)
          }
          badges.cities = servedNames
          const serviceNames = matchedServices.map((s) => s.name).sort(byKo)
          trace.push(`${join(servedNames)} 제공 서비스 ∩ 서비스 scope = ${join(serviceNames)}`)
          if (!serviceWide) badges.services = serviceNames
        }
      }
    }

    // 5. 위치 분기
    const eligible = hiddenReasons.length === 0
    if (eligible) {
      if (serviceWide) {
        trace.push('서비스 scope가 선택한 도시에서 이용 가능한 서비스를 모두 포함')
        placements.push({ surface: 'ride', reason: '서비스 전체 scope → Ride 탭' })
      } else {
        // 선택한 도시에서 이용 가능하지만 이 공지가 빠뜨린 서비스 (전체 선택 후 신규 추가된 서비스 포함)
        const uncovered = uncoveredServices(notice, config, user)
        const missing = uncovered.filter((s) => !inScope(serviceScope, s.id))
        const partialRoutes = uncovered.filter((s) => inScope(serviceScope, s.id))
        if (missing.length > 0) {
          trace.push(
            `선택한 도시에서 이용 가능한 ${join(missing.map((s) => s.name))}이(가) 서비스 scope에 없어 서비스 전체 아님`,
          )
        }
        if (partialRoutes.length > 0) {
          trace.push(
            `${join(partialRoutes.map((s) => s.name))}은(는) 선택한 도시에서 탈 수 있는 노선 중 일부만 골라 서비스 전체 아님`,
          )
        }
        // 중요 공지는 서비스 전체가 아니어도 Ride 탭에 함께 표시한다
        if (notice.important) {
          placements.push({ surface: 'ride', reason: '중요 이동 서비스 공지 → Ride 탭' })
        }
      }
      // 랜딩 화면이 없는 서비스(전담 기사)의 공지는 랜딩 대신 Ride 탭에 표시한다
      const noLanding = matchedServices.filter((s) => !hasLanding(s.id))
      if (noLanding.length > 0 && !placements.some((p) => p.surface === 'ride')) {
        placements.push({
          surface: 'ride',
          reason: `${join(noLanding.map((s) => s.name))}은(는) 랜딩 화면이 없어 Ride 탭에 표시`,
        })
      }
      // 서비스 랜딩 (Ride 탭에 뜨는 공지는 아래에서 랜딩에서 뺀다)
      for (const s of matchedServices.filter((s) => hasLanding(s.id))) {
        placements.push({
          surface: 'landing',
          serviceId: s.id,
          cityIds: servedCities.filter((c) => c.serviceIds.includes(s.id) && covers(c, s.id)).map((c) => c.id),
          reason: `${s.name} 지정 → ${s.name} 랜딩`,
        })
      }
    }

    // 5-1. 중요 공지는 대상 서비스를 예약/이용 중이면 국가 설정·선택 도시와 무관하게 Ride 탭 + 알림 센터.
    // 서비스 랜딩은 Ride 탭에서 도시를 선택해야 들어갈 수 있으므로 예외가 없다
    const booked = notice.important && periodOk ? matchReservations(notice, routes, user).active : []
    if (booked.length > 0) {
      if (!placements.some((p) => p.surface === 'ride')) {
        placements.unshift({ surface: 'ride', reason: '중요 공지 + 대상 서비스 예약/이용 중 → Ride 탭' })
      }
      trace.push('대상 서비스 예약/이용 중 → 국가 설정·선택 도시와 무관하게 Ride 탭·알림 센터')
      hiddenReasons.length = 0
      // 예약 때문에만 보이는 공지는 예약한 도시·서비스를 배지로 쓴다
      if (!eligible) {
        badges.cities = unionByKo(
          [],
          config.cities.filter((c) => booked.some((r) => r.cityId === c.id)).map((c) => c.name),
        )
        badges.services = unionByKo(
          [],
          config.services.filter((s) => booked.some((r) => r.serviceId === s.id)).map((s) => s.name),
        )
      }
    }

    // Ride 탭에 뜨는 공지는 서비스 랜딩에 다시 띄우지 않는다 (같은 공지가 두 번 보이면 헷갈린다)
    if (placements.some((p) => p.surface === 'ride')) {
      const skipped = placements.filter((p) => p.surface === 'landing')
      if (skipped.length > 0) {
        trace.push('Ride 탭에 표시되므로 서비스 랜딩에는 표시하지 않음')
        placements.splice(0, placements.length, ...placements.filter((p) => p.surface !== 'landing'))
      }
    }

    if (eligible || booked.length > 0) {
      placements.push({ surface: 'notification', reason: '유효한 이동 서비스 공지 → 알림 센터' })
    }
  }

  return {
    notice,
    placements,
    trace,
    hiddenReasons,
    badges,
    popup: notice.important ? judgePopup(notice, config, user, periodOk, countryOk) : null,
  }
}

/**
 * 6. 팝업 판정.
 * 이동 서비스 공지는 국가 설정과 "선택한" 도시를 보지 않고, 예약/이용 건의 도시·서비스·기간을 본다.
 */
function judgePopup(
  notice: Notice,
  config: ServiceConfig,
  user: UserState,
  periodOk: boolean,
  countryOk: boolean,
): PopupJudgement {
  const checklist: CheckItem[] = [{ label: '게시 기간 내', ok: periodOk }]
  if (notice.type === 'app') checklist.push({ label: '앱 국가가 국가 scope에 포함', ok: countryOk })
  /** 푸시는 게시 시작에 이미 발송된 OS 알림이라, 그 뒤 이용이 끝나도 남는다 */
  let pushOk = checklist.every((c) => c.ok)
  let reason = '중요 앱 공지 → 앱 실행 시·사용 중 팝업'

  if (notice.type === 'mobility') {
    // 각 단계에 남은 예약을 체크리스트에 보여준다
    const { targeted, inCity, overlapping, active } = matchReservations(notice, routesOf(config), user)
    const describe = (reservations: Reservation[]) => {
      if (reservations.length === 0) return undefined
      const labels = reservations.map((r) => {
        const city = config.cities.find((c) => c.id === r.cityId)?.name ?? r.cityId
        const service = config.services.find((s) => s.id === r.serviceId)?.name ?? r.serviceId
        return `${city} ${service}`
      })
      return join([...new Set(labels)])
    }
    checklist.push(
      { label: '대상 서비스 예약/이용 중', ok: targeted.length > 0, detail: describe(targeted) },
      {
        label: '예약/이용 도시가 도시 scope에 포함',
        ok: inCity.length > 0,
        detail: describe(inCity),
      },
      {
        label: '예약/이용일이 게시 기간과 겹침',
        ok: overlapping.length > 0,
        detail: describe(overlapping),
      },
    )
    pushOk = periodOk && overlapping.length > 0
    checklist.push({ label: '이용이 끝나지 않음', ok: active.length > 0, detail: describe(active) })
    reason = '중요 공지 + 대상 도시·서비스 예약/이용 + 기간 겹침 → 팝업'
  }

  // 푸시 알림은 OS(iOS) 알림이라 앱 안에서 읽거나 "다시 보지 않기"를 눌러도 사라지지 않는다
  const push = pushOk
  // 알림 센터에서 읽은 공지는 "다시 보지 않기"를 누른 것과 같다 (역은 성립하지 않음)
  checklist.push({ label: '알림 센터에서 읽지 않음', ok: !user.readNoticeIds.includes(notice.id) })
  checklist.push({
    label: '"다시 보지 않기" 미선택',
    ok: !user.dismissedPopupIds.includes(notice.id),
  })

  return { show: checklist.every((c) => c.ok), push, reason, checklist }
}

// ── 화면별로 묶기 ──────────────────────────────────────────

export function evaluateAll(notices: Notice[], config: ServiceConfig, user: UserState): AppView {
  const evaluations = [...notices]
    .sort(compareNotices)
    .map((n) => evaluateNotice(n, config, user))

  // 알림 센터에서 읽은 공지는 Guide/Ride/랜딩 카드에서 빠진다 (카드 x 닫기와 같음)
  const unread = evaluations.filter((e) => !user.readNoticeIds.includes(e.notice.id))

  const cardsFor = (surface: Surface, serviceId?: Id): Card[] =>
    unread.flatMap((e) =>
      e.placements
        .filter((p) => p.surface === surface && p.serviceId === serviceId)
        .map((p) => ({ notice: e.notice, reason: p.reason, trace: e.trace })),
    )

  const ctaServices = availableServices(config, user)
  return {
    ctaServices,
    guide: cardsFor('guide'),
    ride: cardsFor('ride'),
    // 랜딩 화면이 없는 서비스(전담 기사)는 랜딩을 그리지 않는다
    landings: ctaServices.filter((s) => hasLanding(s.id)).map((service) => {
      const cities = config.cities.filter(
        (c) => c.countryId === user.countryId && user.cityIds.includes(c.id) && c.serviceIds.includes(service.id),
      )
      /** 이 서비스 랜딩 공지 중 cityIds를 지나고 (노선이 있으면) 노선 scope에도 맞는 것 */
      const landingCards = (cityIds: Id[], routeId?: Id): Card[] =>
        unread.flatMap((e) =>
          e.placements
            .filter(
              (p) =>
                p.surface === 'landing' &&
                p.serviceId === service.id &&
                cityIds.some((id) => p.cityIds?.includes(id)) &&
                // 노선 버튼: 발행 때 고른 노선(전체 선택 + 차후 포함이면 새 노선도)에만. 고르지 않았으면 보이지 않는다
                (!routeId || (!!e.notice.routes && inScope(e.notice.routes, routeId))),
            )
            .map((p) => ({ notice: e.notice, reason: p.reason, trace: e.trace })),
        )
      // 노선형 서비스: 선택한 도시를 지나는 노선마다. 노선이 없으면(목록에 없는 도시) 도시로 대신한다
      const routes = ROUTE_SERVICE_IDS.includes(service.id)
        ? routesOf(config).filter(
            (r) => r.serviceId === service.id && r.cityIds.some((id) => cities.some((c) => c.id === id)),
          )
        : []
      const places: LandingPlace[] =
        routes.length > 0
          ? routes.map((r) => ({
              id: r.id,
              name: r.name,
              cards: landingCards(r.cityIds.filter((id) => cities.some((c) => c.id === id)), r.id),
            }))
          : cities.map((c) => ({ id: c.id, name: c.name, cards: landingCards([c.id]) }))
      return { service, places }
    }),
    notifications: evaluations.flatMap((e) =>
      e.placements
        .filter((p) => p.surface === 'notification')
        .map((p) => ({
          notice: e.notice,
          reason: p.reason,
          trace: e.trace,
          badges: e.badges,
          read: user.readNoticeIds.includes(e.notice.id),
        })),
    ),
    popups: evaluations.filter((e) => e.popup?.show),
    pushes: evaluations.filter((e) => e.popup?.push),
    popupMisses: evaluations.filter((e) => e.popup && !e.popup.show),
    hidden: evaluations.filter((e) => e.placements.length === 0),
    evaluations,
  }
}

/** 공지 1건이 현재 어디에 보이는지 짧은 라벨 목록으로 (발행 목록 표시용) */
export function surfaceLabels(evaluation: Evaluation, config: ServiceConfig): string[] {
  const labels = evaluation.placements.map((p) => {
    if (p.surface === 'guide') return 'Guide 탭'
    if (p.surface === 'ride') return 'Ride 탭'
    if (p.surface === 'notification') return '알림 센터'
    const name = config.services.find((s) => s.id === p.serviceId)?.name ?? p.serviceId
    const cities = (p.cityIds ?? []).map((id) => config.cities.find((c) => c.id === id)?.name ?? id)
    return `${name} 랜딩(${cities.join('·')})`
  })
  if (evaluation.popup?.show) labels.push('팝업')
  return labels
}
