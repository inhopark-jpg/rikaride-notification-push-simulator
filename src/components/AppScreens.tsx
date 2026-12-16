/**
 * 이용자 앱 화면 목업. 공지와 화면 골격 외에는 옅은 스켈레톤으로 채운다.
 * 아이콘: IBM Carbon (@carbon/icons-react, Apache-2.0)
 * 휴대폰 안 글자는 12px 이상 (화면 크기 0.85배에서도 10px 이상)
 */
import {
  AddAlt,
  Camera,
  Flash,
  ArrowLeft,
  Bookmark,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Checkmark,
  Close,
  Location,
  LocationCurrent,
  LocationFilled,
  Menu,
  Notebook,
  Notification,
  Search,
  Van,
  WarningAlt,
} from '@carbon/icons-react'
import { createContext, useContext, useEffect, useRef, useState } from 'react'
import type { ComponentType, PointerEvent, ReactNode } from 'react'
import { layoutCtas } from '../domain/ctaLayout'
import type { CtaSpan } from '../domain/ctaLayout'
import type { City, Notice, Service } from '../domain/types'
import type { Card, NotificationEntry } from '../domain/visibility'
import appIcon from '../assets/RIKARIDE-AppIcon-Square-Light.png'
import { formatPopupDate } from '../domain/format'
import { BadgeCapsule, NotificationListItem } from './NotificationListItem'

type Icon = ComponentType<{ size?: number | string; className?: string }>

/** 랜딩 레이아웃: 출발/도착 입력형(전담 기사·호출버스) vs 노선·정류장 선택형(공항 셔틀·광역 호출버스) */
const ROUTE_LAYOUT = new Set(['공항 셔틀', '광역 호출버스'])

export const PHONE_WIDTH = 390
const PHONE_HEIGHT = 844

// ── 공통 ───────────────────────────────────────────────────

/** 옅은 스켈레톤 블록 */
function Sk({ className = '' }: { className?: string }) {
  return <div className={`shrink-0 bg-[#f0f2f4] ${className}`} />
}

type Shape = 'circle' | 'triangle' | 'square' | 'diamond'
const SHAPE_COLOR = '#c4c9d0'

/** 16×16 안에 그리는 스켈레톤 도형. 모든 도형이 같은 크기로 보이도록 맞춘 좌표 */
function ShapePath({ shape, y = 0 }: { shape: Shape; y?: number }) {
  switch (shape) {
    case 'circle':
      return <circle cx="8" cy={8 + y} r="6" />
    case 'triangle':
      return <path d={`M8 ${1.8 + y} L14.6 ${13.6 + y} H1.4 Z`} />
    case 'square':
      return <rect x="2.5" y={2.5 + y} width="11" height="11" rx="1.5" />
    case 'diamond':
      return <path d={`M8 ${1 + y} L15 ${8 + y} L8 ${15 + y} L1 ${8 + y} Z`} />
  }
}

function ShapeIcon({ shape }: { shape: Shape }) {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill={SHAPE_COLOR} className="shrink-0">
      <ShapePath shape={shape} />
    </svg>
  )
}

/** 출발지(●)–도착지(▲)를 세로선으로 잇는 마커. 입력칸 50px 두 개 + 간격 12px 높이에 맞춘 한 장의 SVG */
function PickupDropoffMarker() {
  return (
    <svg width="16" height="112" viewBox="0 0 16 112" fill={SHAPE_COLOR} className="shrink-0">
      <ShapePath shape="circle" y={17} />
      <line x1="8" y1="35" x2="8" y2="77" stroke={SHAPE_COLOR} strokeWidth="2" strokeLinecap="round" />
      <ShapePath shape="triangle" y={79} />
    </svg>
  )
}

/** 휴대폰 배율. 마우스 이동량(화면 px)을 휴대폰 안 px로 바꿀 때 쓴다. */
const ZoomContext = createContext(1)

/** 휴대폰 틀. 터치 흉내(동그라미 커서, 끌어서 스크롤)는 이용자 앱 표출 결과 열 본문 전체에 걸려 있다. */
export function Phone({ zoom, children }: { zoom: number; children: ReactNode }) {
  return (
    <div style={{ zoom }} className="shrink-0">
      <div
        style={{ width: PHONE_WIDTH, height: PHONE_HEIGHT }}
        className="relative overflow-hidden rounded-[48px] border border-slate-200 bg-white font-sans text-[#121619] shadow-[0_8px_30px_rgba(15,23,42,0.08)]"
      >
        <ZoomContext.Provider value={zoom}>{children}</ZoomContext.Provider>
      </div>
    </div>
  )
}

/** 운영 서비스에 없는 화면 자리. 휴대폰과 같은 크기의 점선 프레임에 안내 문구만 둔다 */
export function EmptyPhone({ zoom, children }: { zoom: number; children: ReactNode }) {
  return (
    <div style={{ zoom }} className="shrink-0">
      <div
        style={{ width: PHONE_WIDTH, height: PHONE_HEIGHT }}
        className="flex flex-col items-center justify-center gap-2 rounded-[48px] border-2 border-dashed border-slate-300 px-10 text-center"
      >
        {children}
      </div>
    </div>
  )
}

function Bell({ unread }: { unread: boolean }) {
  return (
    <span className="relative">
      <Notification size={28} />
      {unread && <span className="absolute -right-0.5 top-0 size-[9px] rounded-full bg-[#ed3c3f]" />}
    </span>
  )
}

function BottomNav({ active }: { active: 'Guide' | 'Ride' | 'My' }) {
  const items: [typeof active, Icon][] = [
    ['Guide', Notebook],
    ['Ride', Van],
    ['My', Bookmark],
  ]
  return (
    <div className="absolute inset-x-5 bottom-[26px] grid h-[64px] grid-cols-3 items-center rounded-full bg-white px-1.5 shadow-[0_4px_24px_rgba(15,23,42,0.12)]">
      {items.map(([label, IconCmp]) => (
        <span
          key={label}
          className={`flex h-[54px] flex-col items-center justify-center gap-0.5 rounded-full text-[12px] ${
            label === active ? 'bg-[#202325] text-[#a2d5f7]' : 'text-[#121619]'
          }`}
        >
          <IconCmp size={24} />
          {label}
        </span>
      ))}
    </div>
  )
}

/** 카드에 마우스를 올리면 보이는 "왜 여기에 보이는가" */
const whyTitle = (card: Card) => [`왜 여기에: ${card.reason}`, ...card.trace.map((t) => `✓ ${t}`)].join('\n')

/** 공지 카드: 가로로 쌓이고 좌우로 스크롤된다. 배지는 붙이지 않는다. */
function NoticeCarousel({
  cards,
  onClose,
  className = '',
}: {
  cards: Card[]
  onClose: (noticeId: string) => void
  className?: string
}) {
  if (cards.length === 0) return null
  return (
    <div
      // 공지 구성이 바뀌면(발행·초기화·닫기 복원) 새로 그려 첫 카드부터 보이게 한다
      key={cards.map((c) => c.notice.id).join()}
      className={`flex snap-x snap-mandatory scroll-px-5 gap-2.5 overflow-x-auto px-5 [scrollbar-width:none] ${className}`}
    >
      {cards.map((card) => (
        <NoticeCard
          key={card.notice.id}
          card={card}
          single={cards.length === 1}
          onClose={() => onClose(card.notice.id)}
        />
      ))}
    </div>
  )
}

function NoticeCard({ card, single, onClose }: { card: Card; single: boolean; onClose: () => void }) {
  const notice: Notice = card.notice
  return (
    <article
      title={whyTitle(card)}
      className={`flex shrink-0 snap-start items-center gap-2.5 rounded-[20px] border py-3.5 pl-4 pr-2.5 ${
        single ? 'w-full' : 'w-[296px]'
      } ${notice.important ? 'border-[#f7c9ca] bg-[#fff5f5]' : 'border-[#e3e6ea] bg-white'}`}
    >
      {/* 공지임을 알리는 아이콘: 일반은 벨, 중요는 경고 */}
      {notice.important ? (
        <WarningAlt size={22} aria-label="중요 공지" className="shrink-0 text-[#ed3c3f]" />
      ) : (
        <Notification size={22} aria-label="공지" className="shrink-0 text-[#121619]" />
      )}
      {/* 제목은 최대 2줄 (어드민 제목 권장 글자 수: NOTICE_TITLE_MAX) */}
      <p
        className={`line-clamp-2 min-w-0 flex-1 break-words text-[18px] font-semibold leading-[27px] ${
          notice.important ? 'text-[#ed3c3f]' : 'text-[#121619]'
        }`}
      >
        {notice.title}
      </p>
      <button
        type="button"
        aria-label="공지 닫기"
        className="flex size-7 shrink-0 items-center justify-center rounded-full text-[#878d96] hover:bg-black/5"
        onClick={onClose}
      >
        <Close size={18} />
      </button>
    </article>
  )
}

// ── Guide 탭 ───────────────────────────────────────────────

export function GuideScreen({
  cards,
  unread,
  onClose,
}: {
  cards: Card[]
  unread: boolean
  onClose: (noticeId: string) => void
}) {
  return (
    <>
      <div className="h-full overflow-y-auto pb-[110px] [scrollbar-width:none]">
        <div className="flex items-center gap-5 px-5 pt-[60px]">
          <Sk className="h-[30px] w-[140px] rounded-full" />
          <span className="ml-auto">
            <Bell unread={unread} />
          </span>
          <Menu size={28} />
        </div>
        <div className="mx-5 mt-7 flex h-[52px] items-center justify-end rounded-full border border-[#e3e6ea] pr-5 text-[#b0b6bd]">
          <Search size={24} />
        </div>
        <NoticeCarousel cards={cards} onClose={onClose} className="mt-6" />
        <div className="mt-7 grid grid-cols-2 gap-x-3 gap-y-6 px-5">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="space-y-2.5">
              <Sk className="h-[180px] rounded-[22px]" />
              <Sk className="h-3.5 w-[80%] rounded-full" />
              <Sk className="h-3.5 w-[50%] rounded-full" />
            </div>
          ))}
        </div>
      </div>
      <BottomNav active="Guide" />
    </>
  )
}

// ── Ride 탭 ────────────────────────────────────────────────

const SPAN_CLASS: Record<CtaSpan, string> = {
  full: 'col-span-6',
  half: 'col-span-3',
  third: 'col-span-2',
}

function ServiceCta({ service, span }: { service: Service; span: CtaSpan }) {
  return (
    <div
      className={`${SPAN_CLASS[span]} flex flex-col justify-end rounded-[24px] bg-[#e3f2fd] px-4 py-4 ${
        span === 'full' ? 'min-h-[120px]' : span === 'half' ? 'h-[115px]' : 'h-[100px] pb-3 text-center'
      }`}
    >
      <p
        className={`truncate font-semibold ${
          span === 'full'
            ? 'text-[20px] leading-[26px]'
            : span === 'half'
              ? 'text-[18px] leading-[22px]'
              : 'text-[14px] leading-[17px]'
        }`}
      >
        {service.name}
      </p>
      {span === 'full' && <Sk className="mt-2 h-3.5 w-[55%] rounded-full !bg-white/70" />}
    </div>
  )
}

/** "다가오는 여정"에 보여줄 예약 1건 */
export interface UpcomingTrip {
  serviceName: string
  cityName: string
  /** 이용일 00:00 */
  day: number
}

const DAY_MS = 24 * 60 * 60 * 1000

/** 다가오는 예약 카드. 하단 탭의 선택 색(짙은 회색 + 하늘색)과 맞춘 간결한 카드 */
function TripCard({ trip, now }: { trip: UpcomingTrip; now: number }) {
  const today = new Date(now)
  const todayStart = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime()
  const days = Math.round((trip.day - todayStart) / DAY_MS)
  const d = new Date(trip.day)
  const weekday = '일월화수목금토'[d.getDay()]
  return (
    <div className="mx-5 flex items-center gap-4 rounded-[24px] bg-[#202325] py-4 pl-5 pr-4">
      <div className="min-w-0 flex-1">
        <p className="truncate text-[18px] font-semibold leading-[26px] text-white">{trip.serviceName}</p>
        <p className="truncate text-[14px] leading-[22px] text-[#a0a5ab]">
          {trip.cityName} · {d.getMonth() + 1}월 {d.getDate()}일 ({weekday})
        </p>
      </div>
      <span className="shrink-0 rounded-full bg-[#a2d5f7] px-3 py-1 text-[15px] font-bold leading-6 text-[#121619]">
        {days <= 0 ? '오늘' : `D-${days}`}
      </span>
      <ChevronRight size={20} className="shrink-0 text-[#6f757c]" />
    </div>
  )
}

export function RideScreen({
  cards,
  country,
  cities,
  services,
  trip,
  now,
  unread,
  onClose,
}: {
  cards: Card[]
  country?: string
  cities: City[]
  services: Service[]
  /** 가장 가까운 예약. 없으면 "다가오는 여정"을 숨긴다 */
  trip?: UpcomingTrip
  now: number
  unread: boolean
  onClose: (noticeId: string) => void
}) {
  const spans = layoutCtas(services.map((s) => s.name))
  return (
    <>
      <div className="h-full overflow-y-auto pb-[110px] [scrollbar-width:none]">
        <div className="flex items-center gap-4 px-4 pt-[52px]">
          <span className="flex size-12 shrink-0 items-center justify-center rounded-full bg-[#f2f4f8]">
            <LocationFilled size={22} />
          </span>
          <span className="flex min-w-0 items-center gap-1.5 text-[18px] font-semibold">
            <span className="truncate">{country ?? '국가 선택'}</span>
            <ChevronDown size={20} className="shrink-0" />
          </span>
          <span className="ml-auto">
            <Bell unread={unread} />
          </span>
          <Menu size={28} className="shrink-0" />
        </div>

        {/* 공지가 없을 때만 인사말을 보여준다 */}
        {cards.length === 0 && (
          <p className="mt-9 px-5 text-[34px] font-bold leading-[44px] tracking-[-0.02em]">
            안녕하세요,
            <br />
            어디로 갈까요?
          </p>
        )}

        {cities.length > 0 && (
        <div className="mt-6 flex gap-2.5 overflow-x-auto px-4 [scrollbar-width:none]">
          {cities.map((c) => (
            <span
              key={c.id}
              className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-full bg-black px-4 text-[16px] font-semibold text-white"
            >
              <Close size={18} />
              {c.name}
            </span>
          ))}
          <span className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-full border border-[#e3e6ea] px-4 text-[16px] font-semibold">
            <AddAlt size={20} />
            도시 추가
          </span>
        </div>
        )}

        <NoticeCarousel cards={cards} onClose={onClose} className="mt-5" />

        {trip && (
          <>
            <p className="mt-8 px-5 text-[20px] font-semibold">다가오는 여정</p>
            <div className="mt-3">
              <TripCard trip={trip} now={now} />
            </div>
          </>
        )}

        <p className="mt-8 px-5 text-[20px] font-semibold">서비스</p>
        <div className="mt-3 grid grid-cols-6 gap-2 px-5">
          {cities.length === 0 ? (
            // 도시를 선택하지 않은 사용자: 도시 선택 유도 카드
            <div className="relative col-span-6 flex min-h-[136px] flex-col justify-end rounded-[24px] bg-[#f2f4f8] px-4 py-4">
              <span className="absolute right-3.5 top-4 flex size-10 items-center justify-center rounded-full bg-white">
                <Location size={22} />
              </span>
              <p className="text-[20px] font-bold leading-[26px]">도시 선택</p>
              <p className="text-[14px] leading-[23px] text-[#878d96]">서비스 이용을 위해 도시를 선택해 주세요</p>
            </div>
          ) : (
            services.length === 0 && (
              <p className="col-span-6 rounded-[24px] bg-[#f6f7f9] px-4 py-8 text-center text-[14px] text-[#878d96]">
                선택한 도시에 이용 가능한 서비스가 없습니다
              </p>
            )
          )}
          {services.map((s, i) => (
            <ServiceCta key={s.id} service={s} span={spans[i]} />
          ))}
        </div>
      </div>
      <BottomNav active="Ride" />
    </>
  )
}

// ── 알림 센터 ──────────────────────────────────────────────

export function NotificationScreen({
  entries,
  onRead,
}: {
  entries: NotificationEntry[]
  onRead: (id: string) => void
}) {
  const unreadCount = entries.filter((e) => !e.read).length
  return (
    <div className="flex h-full flex-col">
      <div className="relative flex h-[128px] shrink-0 items-end justify-center pb-5">
        <span className="absolute bottom-3 left-5 flex size-11 items-center justify-center rounded-full bg-white shadow-[0_2px_12px_rgba(15,23,42,0.12)]">
          <ChevronLeft size={24} />
        </span>
        <span className="text-[18px] font-semibold">알림</span>
      </div>
      <div className="flex shrink-0 gap-2 px-5 pb-3">
        <span className="inline-flex h-10 items-center rounded-full bg-black px-4 text-[16px] font-semibold text-white">
          {unreadCount > 0 ? `공지 · ${unreadCount}` : '공지'}
        </span>
        {[0, 1].map((i) => (
          <span
            key={i}
            className="inline-flex h-10 w-[104px] items-center justify-center rounded-full border border-[#e3e6ea]"
          >
            <Sk className="h-3 w-[56%] rounded-full" />
          </span>
        ))}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto [scrollbar-width:none]">
        {entries.length === 0 && (
          <p className="py-16 text-center text-[15px] text-[#878d96]">새로운 공지가 없습니다</p>
        )}
        {entries.map((entry, i) => (
          <NotificationListItem
            key={entry.notice.id}
            entry={entry}
            divider={i > 0}
            onRead={() => onRead(entry.notice.id)}
          />
        ))}
      </div>
    </div>
  )
}

// ── 서비스 랜딩 ────────────────────────────────────────────

function MapArea({
  places,
  selectedId,
  onSelect,
}: {
  places: { id: string; name: string }[]
  selectedId?: string
  onSelect: (placeId: string) => void
}) {
  return (
    <div className="relative min-h-0 flex-1 bg-[#f1f3f5] [background-image:radial-gradient(#dde1e6_1.5px,transparent_1.5px)] [background-size:16px_16px]"
    >
      <span className="absolute left-5 top-[56px] flex size-12 items-center justify-center rounded-full bg-white shadow-[0_2px_10px_rgba(15,23,42,0.08)]">
        <ArrowLeft size={24} />
      </span>
      {/* 지도를 드래그해 다른 도시(노선형 서비스는 노선)로 옮기는 동작을 대신하는 가상 컨트롤 */}
      <div className="absolute inset-x-0 top-[54%] flex -translate-y-1/2 flex-wrap justify-center gap-2 px-6">
        {places.map((c) => (
          <button
            key={c.id}
            type="button"
            onClick={() => onSelect(c.id)}
            className={`inline-flex h-12 items-center gap-1.5 rounded-full px-5 text-[17px] font-semibold shadow-[0_4px_14px_rgba(15,23,42,0.12)] ${
              c.id === selectedId ? 'bg-[#202325] text-white' : 'bg-white text-[#121619] hover:bg-slate-50'
            }`}
          >
            <LocationFilled size={20} />
            {c.name}
          </button>
        ))}
      </div>
      <span className="absolute bottom-12 right-4 flex size-11 items-center justify-center rounded-full bg-white shadow-[0_2px_10px_rgba(15,23,42,0.1)]">
        <LocationCurrent size={20} />
      </span>
    </div>
  )
}

export function LandingScreen({
  service,
  places,
  selectedId,
  onSelect,
  cards,
  onClose,
}: {
  service: Service
  /** 지도 위 지역 선택 버튼: 도시, 노선형 서비스는 노선 */
  places: { id: string; name: string }[]
  selectedId?: string
  onSelect: (placeId: string) => void
  cards: Card[]
  onClose: (noticeId: string) => void
}) {
  const route = ROUTE_LAYOUT.has(service.name)
  return (
    <div className="flex h-full flex-col">
      <MapArea places={places} selectedId={selectedId} onSelect={onSelect} />
      {/* 바텀시트는 내용만큼만: 입력칸 바로 아래에 버튼 */}
      <div className="relative -mt-8 flex shrink-0 flex-col rounded-t-[32px] bg-white pt-7 shadow-[0_-4px_20px_rgba(15,23,42,0.06)]">
        <NoticeCarousel cards={cards} onClose={onClose} className="mb-5" />
        {route ? (
          <div className="mx-5 rounded-[22px] border border-[#e3e6ea] px-6">
            {(['circle', 'triangle', 'square', 'diamond'] as const).map((shape, i) => (
              <div
                key={shape}
                className={`flex h-[54px] items-center gap-4 ${i < 3 ? 'border-b border-[#eef0f3]' : ''}`}
              >
                <ShapeIcon shape={shape} />
                <Sk className="h-3.5 w-[45%] rounded-full" />
              </div>
            ))}
          </div>
        ) : (
          // 출발지(●)와 도착지(▲)를 세로선으로 이어 승하차 입력으로 읽히게 한다
          <div className="mx-5 flex gap-4">
            <PickupDropoffMarker />
            <div className="flex-1 space-y-3">
              {[0, 1].map((i) => (
                <div key={i} className="flex h-[50px] items-center rounded-full border border-[#e3e6ea] px-5">
                  <Sk className="h-3.5 w-[45%] rounded-full" />
                </div>
              ))}
            </div>
          </div>
        )}
        <Sk className="mx-5 mb-[34px] mt-6 h-[54px] rounded-full !bg-[#e6e9ec]" />
      </div>
    </div>
  )
}

// ── 팝업 ───────────────────────────────────────────────────
// Figma SSoT: RIKARIDE - Rider App > 중요 공지 바텀시트
//   critical-notification-bottomsheet (node 18587:152173), notification-bottomsheet-bottom-bar (node 18587:133375)

export interface PopupItem {
  notice: Notice
  /** 알림 센터 list item과 같은 배지 */
  badges: NotificationEntry['badges']
  /** 마우스를 올리면 보이는 팝업 조건 체크리스트 */
  tooltip: string
}

/** 접힌 / 펼친 바텀시트 최대 높이 (Figma: 844 화면에서 591 / 788) */
const SHEET_COLLAPSED = 591
const SHEET_EXPANDED = 788
/** 이만큼(휴대폰 안 px) 위로 끌면 펼친다 */
const EXPAND_DRAG = 6

/** Figma checkbox-ghost-btn: 둥근 체크 + 라벨 */
function GhostCheckbox({ checked, onChange, label }: { checked: boolean; onChange: (checked: boolean) => void; label: string }) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className="mx-auto flex h-10 items-center gap-1 pr-2 text-[15px] leading-[26px] text-[#555b61]"
    >
      <span className="flex size-10 items-center justify-center">
        <span
          className={`flex size-5 items-center justify-center rounded-full ${
            checked ? 'bg-black text-white' : 'border-[1.5px] border-[#555b61]'
          }`}
        >
          {checked && <Checkmark size={14} />}
        </span>
      </span>
      {label}
    </button>
  )
}

/**
 * 중요 공지 바텀시트 (Figma SSoT 기준).
 * - 여러 건이면 상단에 "현재 / 총" 표시. "이전"은 첫 슬라이드에서 비활성, "확인"은 다음 슬라이드로 넘기고
 *   마지막 슬라이드에서 시트를 닫는다. 1건이면 "확인"으로 바로 닫는다. (화살표·스와이프 없음)
 * - "이 공지 다시 보지 않기"는 시트에 뜬 중요 공지 전체에 대한 체크 하나다. 어느 슬라이드에서 체크해도
 *   다른 슬라이드에서 체크된 채로 보이고, 시트를 닫을 때 시트에 뜬 공지 모두에 적용한다.
 * - 내용이 다 보이지 않을 때 아래로 스크롤하면 시트가 먼저 펼쳐진 뒤 그 안에서 스크롤된다.
 */
function PopupSheet({
  items,
  onConfirm,
}: {
  items: PopupItem[]
  onConfirm: (dismissIds: string[]) => void
}) {
  const zoom = useContext(ZoomContext)
  const [index, setIndex] = useState(0)
  /** 시트 전체에 대한 "다시 보지 않기" (공지마다 따로 체크하지 않는다) */
  const [dontShowAgain, setDontShowAgain] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const bodyRef = useRef<HTMLDivElement>(null)
  const dragStart = useRef<number | null>(null)
  const { notice, badges, tooltip } = items[index]
  const multiple = items.length > 1
  const last = index === items.length - 1

  const overflowing = () => {
    const el = bodyRef.current
    return !!el && el.scrollHeight > el.clientHeight + 1
  }
  const expandIfNeeded = () => {
    if (!expanded && overflowing()) {
      setExpanded(true)
      return true
    }
    return false
  }

  const go = (next: number) => {
    setIndex(next)
    bodyRef.current?.scrollTo({ top: 0 })
  }

  // 접힌 상태에서 휠을 아래로 굴리면 페이지 대신 시트를 펼친다
  useEffect(() => {
    const el = bodyRef.current
    if (!el || expanded) return
    const onWheel = (e: WheelEvent) => {
      if (e.deltaY > 0 && expandIfNeeded()) e.preventDefault()
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  })

  return (
    <div
      style={{ maxHeight: expanded ? SHEET_EXPANDED : SHEET_COLLAPSED }}
      className="absolute inset-x-0 bottom-0 flex flex-col rounded-t-[32px] bg-white shadow-[0_-8px_30px_rgba(15,23,42,0.12)] transition-[max-height] duration-300 ease-out"
    >
      {/* bottomsheet-handle */}
      <div className="flex h-5 shrink-0 items-center justify-center">
        <div className="h-1 w-12 rounded-full bg-[#dfe2e6]" />
      </div>

      {/* 접힌 동안에는 끌기를 터치 흉내 대신 여기서 받아 "펼치기"로 쓴다 (data-swipe) */}
      <div
        ref={bodyRef}
        data-swipe={expanded ? undefined : true}
        title={tooltip}
        className={`min-h-0 flex-1 px-5 pb-5 pt-5 ${expanded ? 'overflow-y-auto' : 'overflow-hidden'}`}
        onPointerDown={(e: PointerEvent) => {
          if (!expanded && e.button === 0) dragStart.current = e.clientY
        }}
        onPointerMove={(e: PointerEvent) => {
          if (dragStart.current === null) return
          if ((dragStart.current - e.clientY) / zoom >= EXPAND_DRAG) {
            dragStart.current = null
            expandIfNeeded()
          }
        }}
        onPointerUp={() => (dragStart.current = null)}
        onPointerCancel={() => (dragStart.current = null)}
      >
        {/* notification-content-section */}
        <div className="space-y-1">
          <p className="break-words text-[24px] font-semibold leading-8">{notice.title}</p>
          <p className="text-[15px] leading-[26px] text-[#878d96]">{formatPopupDate(notice.period.start)}</p>
          <div className="flex flex-wrap gap-1 pt-1">
            <BadgeCapsule kind="important" text="중요" size="sm" />
            {badges.cities.map((city) => (
              <BadgeCapsule key={city} kind="city" text={city} size="sm" />
            ))}
            {badges.services.map((service) => (
              <BadgeCapsule key={service} kind="service" text={service} size="sm" />
            ))}
          </div>
        </div>
        <div className="my-4 h-px bg-[rgba(14,15,17,0.1)]" />
        <p className="whitespace-pre-wrap break-words text-[15px] leading-6 text-[#121619]">{notice.body}</p>
      </div>

      {/* notification-bottomsheet-bottom-bar */}
      <div className="shrink-0 border-t border-[#eef0f3] px-5 pb-[34px] pt-2">
        {multiple && (
          <p className="text-center text-[15px] font-medium leading-[26px] tabular-nums text-[#555b61]">
            {index + 1} / {items.length}
          </p>
        )}
        <div className="mt-2 flex gap-2">
          {multiple && (
            <button
              type="button"
              disabled={index === 0}
              className="h-12 flex-1 rounded-full border border-[#c9cdd2] text-[16px] font-semibold text-[#121619] disabled:text-[#c9cdd2]"
              onClick={() => go(index - 1)}
            >
              이전
            </button>
          )}
          <button
            type="button"
            className="h-12 flex-1 rounded-full bg-black text-[16px] font-semibold text-white hover:bg-[#202325]"
            onClick={() => (last ? onConfirm(dontShowAgain ? items.map((i) => i.notice.id) : []) : go(index + 1))}
          >
            확인
          </button>
        </div>
        <div className="mt-2 flex">
          <GhostCheckbox
            label="이 공지 다시 보지 않기"
            checked={dontShowAgain}
            onChange={setDontShowAgain}
          />
        </div>
      </div>
    </div>
  )
}

export function PopupScreen({
  background,
  items,
  onConfirm,
  onRelaunch,
  closedAll,
}: {
  /** 팝업 뒤에 깔리는 화면 */
  background: ReactNode
  /** 지금 떠 있는 팝업들. 비어 있으면 표출 없음 */
  items: PopupItem[]
  /** 확인: 이번 실행에서 시트를 닫고, "다시 보지 않기"를 체크했으면 시트에 뜬 공지 모두 다시 보지 않기 */
  onConfirm: (dismissIds: string[]) => void
  onRelaunch: () => void
  closedAll: boolean
}) {
  return (
    <>
      {background}
      <div className="absolute inset-0 bg-black/40">
        {items.length > 0 ? (
          <PopupSheet key={items.map((i) => i.notice.id).join()} items={items} onConfirm={onConfirm} />
        ) : (
          <div className="flex h-full items-center justify-center">
            {closedAll ? (
              <button
                type="button"
                className="rounded-full bg-white px-5 py-2.5 text-[15px] font-semibold"
                onClick={onRelaunch}
              >
                앱 다시 실행
              </button>
            ) : (
              <p className="rounded-full bg-white px-4 py-2 text-[14px] font-semibold text-[#121619]">
                표출되는 팝업 없음
              </p>
            )}
          </div>
        )}
      </div>
    </>
  )
}

// ── 잠금화면 푸시 알림 ──────────────────────────────────────

const WEEKDAYS = '일월화수목금토'

/** 푸시 도착 시각을 잠금화면 표기로: 지금 / n분 전 / n시간 전 / n일 전 */
function pushAge(sentAt: number, now: number): string {
  const minutes = Math.floor((now - sentAt) / 60000)
  if (minutes < 1) return '지금'
  if (minutes < 60) return `${minutes}분 전`
  if (minutes < 60 * 24) return `${Math.floor(minutes / 60)}시간 전`
  return `${Math.floor(minutes / (60 * 24))}일 전`
}

function PushCard({ notice, now }: { notice: Notice; now: number }) {
  return (
    <article className="flex gap-3 rounded-[22px] bg-white/75 px-3.5 py-3 shadow-[0_2px_12px_rgba(15,23,42,0.08)] backdrop-blur">
      <img src={appIcon} alt="" className="size-[38px] shrink-0 rounded-[9px]" />
      <div className="min-w-0 flex-1">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[13px] font-semibold uppercase tracking-wide text-[#555b61]">RIKARIDE</span>
          {/* 게시 시작 시각에 발송된 것으로 본다 */}
          <span className="shrink-0 text-[13px] text-[#878d96]">{pushAge(notice.period.start, now)}</span>
        </div>
        <p className="mt-0.5 line-clamp-1 text-[15px] font-semibold leading-[22px] text-[#121619]">{notice.title}</p>
        <p className="line-clamp-2 text-[14px] leading-[20px] text-[#3b4046]">{notice.body}</p>
      </div>
    </article>
  )
}

/** 스마트폰 잠금화면. 중요 공지는 팝업과 함께 앱 푸시 알림으로도 온다. */
export function LockScreen({ now, notices }: { now: number; notices: Notice[] }) {
  const d = new Date(now)
  const date = `${d.getMonth() + 1}월 ${d.getDate()}일 ${WEEKDAYS[d.getDay()]}요일`
  const time = `${d.getHours() % 12 || 12}:${String(d.getMinutes()).padStart(2, '0')}`
  return (
    <div className="absolute inset-0 flex flex-col bg-[linear-gradient(165deg,#c7d4ea_0%,#dcd7ee_45%,#f1e5dc_100%)]">
      <div className="shrink-0 pt-[76px] text-center text-[#1c2430]">
        <p className="text-[18px] font-semibold opacity-80">{date}</p>
        <p className="mt-1 text-[88px] font-bold leading-none tracking-tight opacity-90">{time}</p>
      </div>
      <div className="mt-8 min-h-0 flex-1 space-y-2 overflow-y-auto px-3 pb-4 [scrollbar-width:none]">
        {notices.length === 0 ? (
          <p className="mx-auto mt-24 w-fit rounded-full bg-white px-4 py-2 text-[14px] font-semibold text-[#121619]">
            표출되는 푸시 알림 없음
          </p>
        ) : (
          notices.map((n) => <PushCard key={n.id} notice={n} now={now} />)
        )}
      </div>
      <div className="flex shrink-0 items-center justify-between px-12 pb-3">
        {[Flash, Camera].map((IconCmp, i) => (
          <span key={i} className="flex size-[50px] items-center justify-center rounded-full bg-black/15 text-white">
            <IconCmp size={22} />
          </span>
        ))}
      </div>
      <div className="mx-auto mb-2 h-[5px] w-[134px] shrink-0 rounded-full bg-black/70" />
    </div>
  )
}
