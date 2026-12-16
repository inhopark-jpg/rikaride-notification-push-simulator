/**
 * 노선형 서비스(intercity route bus 성격: 공항 셔틀, 광역 호출버스)의 노선.
 *
 * 노선은 아래 목록(ROUTE_CATALOG)으로 고정한다. 광역 호출버스 노선은 {지역1}↔{지역2} 양식이다.
 * - 양방향 노선(서울 ↔ 화성): 두 지역 중 어느 쪽을 골라도 노선이 나온다.
 * - 단일방향 노선(서울 → 용인): 출발 지역을 골랐을 때만 나온다. 용인에서 서울로는 갈 수 없기 때문이다.
 * 발행 도시 선택(어드민)과 이용자가 고른 도시(이용자 앱) 모두 같은 규칙을 쓴다.
 *
 * 노선의 탑승 도시 중 서비스 설정에 있고 해당 서비스를 제공하는 곳만 노선의 도시가 되며,
 * 그런 도시가 하나도 없으면 노선이 생기지 않는다.
 *
 * 서비스 설정과 노선이 어긋나지 않도록, 노선형 서비스를 제공하지만 목록에 탈 노선이 없는 도시에는
 * 예시 노선을 자동으로 만든다 (예: 용인에 공항 셔틀을 켜면 "인천공항 ↔ 용인").
 */
import { cityId, serviceId } from './config'
import type { Id, ServiceConfig } from './types'

export interface Route {
  id: Id
  name: string
  serviceId: Id
  /** 이 노선을 탈 수 있는 도시. 이 중 하나라도 발행 대상 도시(또는 이용자가 고른 도시)면 노선이 나온다 */
  cityIds: Id[]
}

export const AIRPORT_SHUTTLE = serviceId('공항 셔틀')
export const REGIONAL_BUS = serviceId('광역 호출버스')

/** 노선 단위로 공지를 발행하는 서비스 (표시 순서) */
export const ROUTE_SERVICE_IDS: Id[] = [AIRPORT_SHUTTLE, REGIONAL_BUS]

type CatalogEntry =
  /**
   * 공항 셔틀: 공항 ↔ 지역 노선. 공항과 지역 모두 서비스 도시 안에 있고(인천공항·송도는 인천, 강남은 서울),
   * 노선은 양쪽 도시의 노선이다 (인천공항 ↔ 강남은 인천·서울 노선, 인천공항 ↔ 송도는 인천 노선)
   */
  | { service: Id; airport: string; area: string; city: string }
  /** 광역 호출버스: 지역 간 노선. oneWay면 from에서 to 방향으로만 운행 */
  | { service: Id; from: string; to: string; oneWay: boolean }

/** 공항 셔틀 노선의 공항과 그 공항이 있는 서비스 도시 */
const AIRPORT = { name: '인천공항', city: '인천' }

const ROUTE_CATALOG: CatalogEntry[] = [
  { service: AIRPORT_SHUTTLE, airport: AIRPORT.name, area: '송도', city: '인천' },
  { service: AIRPORT_SHUTTLE, airport: AIRPORT.name, area: '강남', city: '서울' },
  { service: REGIONAL_BUS, from: '서울', to: '화성', oneWay: false },
  { service: REGIONAL_BUS, from: '인천', to: '용인', oneWay: false },
  { service: REGIONAL_BUS, from: '서울', to: '용인', oneWay: true },
  { service: REGIONAL_BUS, from: '화성', to: '인천', oneWay: true },
]

/** 노선 이름과 탈 수 있는 도시 이름 */
function describe(entry: CatalogEntry): { name: string; boarding: string[] } {
  if ('airport' in entry) {
    return { name: `${entry.airport} ↔ ${entry.area}`, boarding: [...new Set([AIRPORT.city, entry.city])] }
  }
  const { from, to, oneWay } = entry
  return oneWay
    ? { name: `${from} → ${to}`, boarding: [from] }
    : { name: `${from} ↔ ${to}`, boarding: [from, to] }
}

const route = (service: Id, name: string, cityIds: Id[]): Route => ({
  id: `rt-${service}-${name}`,
  name,
  serviceId: service,
  cityIds,
})

export function routesOf(config: ServiceConfig): Route[] {
  const offers = (id: Id, service: Id) => config.cities.some((c) => c.id === id && c.serviceIds.includes(service))
  const listed = ROUTE_CATALOG.flatMap((entry) => {
    const { name, boarding } = describe(entry)
    const cityIds = boarding.map(cityId).filter((id) => offers(id, entry.service))
    return cityIds.length > 0 ? [route(entry.service, name, cityIds)] : []
  })
  return ROUTE_SERVICE_IDS.flatMap((service) => [
    ...listed.filter((r) => r.serviceId === service),
    ...exampleRoutes(config, service, listed),
  ])
}

/**
 * 서비스 설정에서 노선형 서비스를 제공하지만 목록에 탈 노선이 없는 도시의 예시 노선 (양방향).
 * - 공항 셔틀: 인천공항 ↔ {도시}. 목록 노선처럼 공항이 있는 인천의 노선이기도 하다.
 *   인천과 다른 국가의 도시는 인천공항과 이을 수 없어 {도시} 공항 ↔ {도시} 시내
 * - 광역 호출버스: {도시} ↔ {같은 국가에서 광역 호출버스를 제공하는 다른 도시 중 첫 번째}.
 *   그런 도시가 없으면 노선을 만들 수 없어, 이용자 앱 랜딩은 도시 버튼으로 대신한다.
 */
function exampleRoutes(config: ServiceConfig, service: Id, listed: Route[]): Route[] {
  const offering = config.cities.filter((c) => c.serviceIds.includes(service))
  const covered = new Set(listed.filter((r) => r.serviceId === service).flatMap((r) => r.cityIds))
  return offering
    .filter((c) => !covered.has(c.id))
    .flatMap((c) => {
      if (service === AIRPORT_SHUTTLE) {
        const airportCity = config.cities.find((o) => o.id === cityId(AIRPORT.city))
        if (airportCity && airportCity.countryId !== c.countryId) {
          return [route(service, `${c.name} 공항 ↔ ${c.name} 시내`, [c.id])]
        }
        const boarding = offering.some((o) => o.id === airportCity?.id) ? [airportCity!.id, c.id] : [c.id]
        return [route(service, `${AIRPORT.name} ↔ ${c.name}`, boarding)]
      }
      const other = offering.find((o) => o.id !== c.id && o.countryId === c.countryId)
      return other ? [route(service, `${c.name} ↔ ${other.name}`, [c.id, other.id])] : []
    })
}
