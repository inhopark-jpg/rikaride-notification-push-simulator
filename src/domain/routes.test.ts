import { describe, expect, it } from 'vitest'
import { cityId, configFromSpec, countryId, serviceId } from './config'
import { routesOf } from './routes'
import { evaluateAll } from './visibility'
import {
  buildNotice,
  emptyDraft,
  normalizeDraft,
  publishError,
  routeOptions,
  routesLocked,
  selectedRouteServices,
} from './publish'
import type { NoticeDraft, ScopeDraft } from './publish'

const config = configFromSpec([
  [
    '한국',
    [
      ['인천', ['호출버스', '공항 셔틀', '광역 호출버스']],
      ['서울', ['호출버스', '광역 호출버스', '공항 셔틀']],
      ['용인', ['광역 호출버스']],
      ['화성', ['광역 호출버스']],
      ['부산', ['호출버스']],
    ],
  ],
  ['태국', [['방콕', ['공항 셔틀']]]],
])
const pick = (ids: string[]): ScopeDraft => ({ all: false, includeFuture: false, ids })
const draft = (cities: string[], services: string[], routes: string[] = []): NoticeDraft => ({
  ...emptyDraft(0, 'mobility'),
  countries: pick([countryId('한국')]),
  cities: pick(cities.map(cityId)),
  services: pick(services.map(serviceId)),
  routes: pick(routes),
})
const names = (d: NoticeDraft) =>
  routeOptions(config, d.countries, d.cities, d.services).map((r) => r.name)

describe('발행 대상 노선', () => {
  it('노선형 서비스를 골랐을 때만 노선 컨테이너 대상', () => {
    expect(selectedRouteServices(config, draft(['인천'], ['호출버스']))).toEqual([])
    expect(selectedRouteServices(config, draft(['인천'], ['광역 호출버스', '공항 셔틀'])).map((s) => s.name)).toEqual([
      '공항 셔틀',
      '광역 호출버스',
    ])
  })

  it('발행 대상 도시를 지나는 노선만 보인다', () => {
    // 공항 셔틀 노선은 공항 쪽(인천공항: 인천)과 지역 쪽(송도: 인천, 강남: 서울) 도시 모두의 노선
    expect(names(draft(['인천'], ['공항 셔틀']))).toEqual(['인천공항 ↔ 송도', '인천공항 ↔ 강남'])
    expect(names(draft(['서울'], ['공항 셔틀']))).toEqual(['인천공항 ↔ 강남'])
    expect(names(draft(['서울'], ['광역 호출버스']))).toEqual(['서울 ↔ 화성', '서울 → 용인'])
    expect(names(draft(['인천', '서울'], ['공항 셔틀', '광역 호출버스']))).toEqual([
      '인천공항 ↔ 송도',
      '인천공항 ↔ 강남',
      '서울 ↔ 화성',
      '인천 ↔ 용인',
      '서울 → 용인',
    ])
  })

  it('양방향 노선은 두 지역 중 하나만 골라도, 단일방향 노선은 출발 지역을 골라야 보인다', () => {
    // 서울 ↔ 화성: 화성만 골라도 보인다. 화성 → 인천: 출발지 화성이므로 보인다
    expect(names(draft(['화성'], ['광역 호출버스']))).toEqual(['서울 ↔ 화성', '화성 → 인천'])
    // 인천 ↔ 용인은 보이지만, 서울 → 용인은 용인에서 탈 수 없으므로 보이지 않는다
    expect(names(draft(['용인'], ['광역 호출버스']))).toEqual(['인천 ↔ 용인'])
    // 화성 → 인천은 인천에서 탈 수 없다
    expect(names(draft(['인천'], ['광역 호출버스']))).toEqual(['인천 ↔ 용인'])
  })

  it('이용자 앱도 같은 규칙: 용인만 고른 사용자에게 서울 → 용인 노선은 없다', () => {
    const landingRoutes = (city: string) =>
      evaluateAll([], config, {
        countryId: countryId('한국'),
        cityIds: [cityId(city)],
        reservations: [],
        now: 0,
        dismissedPopupIds: [],
        readNoticeIds: [],
      })
        .landings.find((l) => l.service.id === serviceId('광역 호출버스'))!
        .places.map((p) => p.name)
    expect(landingRoutes('용인')).toEqual(['인천 ↔ 용인'])
    expect(landingRoutes('서울')).toEqual(['서울 ↔ 화성', '서울 → 용인'])
  })

  it('노선형 서비스마다 노선을 하나 이상 골라야 발행할 수 있다', () => {
    const shuttle = 'rt-sv-공항 셔틀-인천공항 ↔ 송도'
    const both = ['인천', '서울']
    expect(publishError(draft(both, ['공항 셔틀', '광역 호출버스']), config)).toBe('발행 대상 공항 셔틀 노선을 선택하세요')
    expect(publishError(draft(both, ['공항 셔틀', '광역 호출버스'], [shuttle]), config)).toBe(
      '발행 대상 광역 호출버스 노선을 선택하세요',
    )
    const ok = draft(both, ['공항 셔틀', '광역 호출버스'], [shuttle, 'rt-sv-광역 호출버스-서울 → 용인'])
    expect(publishError(ok, config)).toBeNull()
    expect(buildNotice(ok, config, { id: 'n', publishedAt: 0 }).routes?.ids).toHaveLength(2)
  })

  it('노선형 서비스를 빼면 노선 선택도 정리되고 공지에 노선이 없다', () => {
    const d = draft(['인천'], ['호출버스'], ['rt-sv-공항 셔틀-인천공항 ↔ 송도'])
    expect(buildNotice(d, config, { id: 'n', publishedAt: 0 }).routes).toBeUndefined()
  })

  it('노선형 서비스 랜딩은 노선마다 버튼이 있고, 공지는 고른 노선에만 보인다', () => {
    const d = draft(['서울'], ['광역 호출버스'], ['rt-sv-광역 호출버스-서울 → 용인'])
    const notice = buildNotice({ ...d, start: 0, end: 10 }, config, { id: 'n', publishedAt: 0 })
    const v = evaluateAll([notice], config, {
      countryId: countryId('한국'),
      cityIds: [cityId('서울')],
      reservations: [],
      now: 5,
      dismissedPopupIds: [],
      readNoticeIds: [],
    })
    const landing = v.landings.find((l) => l.service.id === serviceId('광역 호출버스'))!
    expect(landing.places.map((p) => [p.name, p.cards.length])).toEqual([
      ['서울 ↔ 화성', 0],
      ['서울 → 용인', 1],
    ])
    // 노선을 하나도 고르지 않은 공지는 어느 노선에도 보이지 않는다
    const none = buildNotice({ ...draft(['서울'], ['광역 호출버스']), start: 0, end: 10 }, config, { id: 'm', publishedAt: 0 })
    const v2 = evaluateAll([none], config, {
      countryId: countryId('한국'),
      cityIds: [cityId('서울')],
      reservations: [],
      now: 5,
      dismissedPopupIds: [],
      readNoticeIds: [],
    })
    expect(v2.landings.find((l) => l.service.id === serviceId('광역 호출버스'))!.places.every((p) => p.cards.length === 0)).toBe(true)
    // 일반 서비스 랜딩은 그대로 도시
    expect(v.landings.find((l) => l.service.id === serviceId('호출버스'))!.places.map((p) => p.name)).toEqual(['서울'])
  })

  it('고른 노선은 도시 scope와 무관하게 그 노선을 탈 수 있는 도시의 이용자에게 보인다', () => {
    // 어드민은 서울만 골라 서울 ↔ 화성 노선에 발행
    const route = 'rt-sv-광역 호출버스-서울 ↔ 화성'
    const notice = buildNotice(
      { ...draft(['서울'], ['호출버스', '광역 호출버스'], [route]), start: 0, end: 10 },
      config,
      { id: 'n', publishedAt: 0 },
    )
    const viewOf = (cities: string[]) =>
      evaluateAll([notice], config, {
        countryId: countryId('한국'),
        cityIds: cities.map(cityId),
        reservations: [],
        now: 5,
        dismissedPopupIds: [],
        readNoticeIds: [],
      })
    const routeCards = (cities: string[]) =>
      viewOf(cities)
        .landings.find((l) => l.service.id === serviceId('광역 호출버스'))!
        .places.filter((p) => p.cards.length > 0)
        .map((p) => p.name)
    // 서울만, 화성만, 둘 다: 모두 서울 ↔ 화성 노선에 보인다
    expect(routeCards(['서울'])).toEqual(['서울 ↔ 화성'])
    expect(routeCards(['화성'])).toEqual(['서울 ↔ 화성'])
    expect(routeCards(['서울', '화성'])).toEqual(['서울 ↔ 화성'])
    expect(viewOf(['화성']).notifications).toHaveLength(1)
    // 노선 때문에 다른 서비스의 대상 도시가 넓어지지는 않는다: 인천 호출버스 랜딩에는 없다
    const incheon = viewOf(['인천']).landings.find((l) => l.service.id === serviceId('호출버스'))!
    expect(incheon.places.every((p) => p.cards.length === 0)).toBe(true)
  })

  it('도시 scope에 도착 도시가 있어도 단일방향 노선 공지는 도착 도시 이용자에게 보이지 않는다', () => {
    // 어드민에서 서울·용인을 골라 서울 → 용인에 발행 (프로토타입에서 발견된 경우)
    const notice = buildNotice(
      { ...draft(['서울', '용인'], ['광역 호출버스'], ['rt-sv-광역 호출버스-서울 → 용인']), start: 0, end: 10 },
      config,
      { id: 'n', publishedAt: 0 },
    )
    const viewOf = (city: string) =>
      evaluateAll([notice], config, {
        countryId: countryId('한국'),
        cityIds: [cityId(city)],
        reservations: [],
        now: 5,
        dismissedPopupIds: [],
        readNoticeIds: [],
      })
    const yongin = viewOf('용인')
    expect(yongin.notifications).toHaveLength(0)
    expect(yongin.hidden[0].hiddenReasons).toEqual(['선택한 도시(용인)에서 탈 수 있는 대상 노선이 없음'])
    expect(viewOf('서울').notifications).toHaveLength(1)
  })

  it('단일방향 노선은 도착 도시 이용자에게 보이지 않는다', () => {
    const notice = buildNotice(
      { ...draft(['서울'], ['광역 호출버스'], ['rt-sv-광역 호출버스-서울 → 용인']), start: 0, end: 10 },
      config,
      { id: 'n', publishedAt: 0 },
    )
    const v = evaluateAll([notice], config, {
      countryId: countryId('한국'),
      cityIds: [cityId('용인')],
      reservations: [],
      now: 5,
      dismissedPopupIds: [],
      readNoticeIds: [],
    })
    expect(v.notifications).toHaveLength(0)
  })

  it('노선형 서비스를 제공하지만 목록에 노선이 없는 도시에는 예시 노선이 생긴다', () => {
    const withYongin = configFromSpec([
      [
        '한국',
        [
          ['인천', ['공항 셔틀', '광역 호출버스']],
          ['서울', ['광역 호출버스']],
          ['용인', ['공항 셔틀', '광역 호출버스']],
          ['부산', ['광역 호출버스']],
        ],
      ],
      ['태국', [['방콕', ['광역 호출버스']]]],
    ])
    const of = (name: string) =>
      routesOf(withYongin)
        .filter((r) => r.serviceId === serviceId(name))
        .map((r) => r.name)
    // 용인에 공항 셔틀을 켜면 인천공항 ↔ 용인
    // 서울은 공항 셔틀을 제공하지 않지만, 인천공항 ↔ 강남은 인천 노선이라 남는다
    expect(of('공항 셔틀')).toEqual(['인천공항 ↔ 송도', '인천공항 ↔ 강남', '인천공항 ↔ 용인'])
    // 자동으로 생긴 인천공항 ↔ 용인도 인천·용인 노선
    expect(routesOf(withYongin).find((r) => r.name === '인천공항 ↔ 용인')!.cityIds).toEqual([cityId('인천'), cityId('용인')])
    // 다른 국가 도시는 인천공항과 잇지 않는다
    expect(routesOf(config).filter((r) => r.serviceId === serviceId('공항 셔틀')).map((r) => [r.name, r.cityIds])).toEqual([
      ['인천공항 ↔ 송도', [cityId('인천')]],
      ['인천공항 ↔ 강남', [cityId('인천'), cityId('서울')]],
      ['방콕 공항 ↔ 방콕 시내', [cityId('방콕')]],
    ])
    // 부산은 목록에 노선이 없어 같은 국가의 첫 광역 호출버스 도시와 잇는다. 방콕은 이을 도시가 없다
    expect(of('광역 호출버스')).toEqual(['서울 ↔ 화성', '인천 ↔ 용인', '서울 → 용인', '부산 ↔ 인천'])
  })

  describe('서비스 전체(Ride 탭) 판정에 노선 반영', () => {
    const seoulUser = {
      countryId: countryId('한국'),
      cityIds: [cityId('서울')],
      reservations: [],
      now: 5,
      dismissedPopupIds: [],
      readNoticeIds: [],
    }
    // 서울에서 이용 가능한 서비스: 호출버스, 광역 호출버스(서울 ↔ 화성, 서울 → 용인), 공항 셔틀(인천공항 ↔ 강남)
    const seoulServices = ['호출버스', '광역 호출버스', '공항 셔틀']
    const allSeoulRoutes = ['rt-sv-광역 호출버스-서울 ↔ 화성', 'rt-sv-광역 호출버스-서울 → 용인', 'rt-sv-공항 셔틀-인천공항 ↔ 강남']
    const ride = (routes: string[]) => {
      const notice = buildNotice({ ...draft(['서울'], seoulServices, routes), start: 0, end: 10 }, config, {
        id: 'n',
        publishedAt: 0,
      })
      return evaluateAll([notice], config, seoulUser).ride.length
    }

    it('서비스를 모두 골라도 선택한 도시의 노선을 모두 골라야 Ride 탭', () => {
      expect(ride(allSeoulRoutes)).toBe(1)
      // 서울 → 용인을 빼면 일부 노선이라 랜딩에만
      expect(ride(allSeoulRoutes.filter((id) => !id.includes('서울 → 용인')))).toBe(0)
    })

    it('다른 도시에서만 탈 수 있는 노선은 보지 않는다', () => {
      // 인천 ↔ 용인, 화성 → 인천, 인천공항 ↔ 송도는 서울에서 탈 수 없으므로 빠져도 서비스 전체
      expect(ride(allSeoulRoutes)).toBe(1)
    })

    it('서비스를 전체 + 차후 포함으로 고르면 노선도 전체 + 차후 포함으로 잠긴다', () => {
      const d = {
        ...draft(['서울'], [], ['rt-sv-광역 호출버스-서울 ↔ 화성']),
        services: { all: true, includeFuture: true, ids: [] },
      }
      expect(routesLocked(d)).toBe(true)
      const routes = normalizeDraft(d, config).routes
      expect(routes.all && routes.includeFuture).toBe(true)
      expect(publishError(d, config)).toBeNull()
      // 차후 포함이 아닌 전체 선택은 잠그지 않는다
      expect(routesLocked({ services: { all: true, includeFuture: false, ids: [] } })).toBe(false)
    })
  })
})

