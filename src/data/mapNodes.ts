import type { ZoneId } from '../core/types';

export interface BeltWaypoint {
  wp: number;
  xPct: number;
  yPct: number;
}

export interface BonusPadNode {
  wp: number;
  zone: ZoneId;
  label: string;
}

export const ZONE_META: Record<
  ZoneId,
  { name: string; title: string; color: string; bgBadge: string; textBadge: string; palette: string[] }
> = {
  1: {
    name: 'Khu 1',
    title: 'Nhập môn & Dữ liệu (Bài 16–18)',
    color: '#38BDF8',
    bgBadge: 'rgba(56, 189, 248, 0.2)',
    textBadge: '#7DD3FC',
    palette: ['#E0F2FE', '#7DD3FC', '#38BDF8', '#0284C7', '#0369A1'],
  },
  2: {
    name: 'Khu 2',
    title: 'Điều khiển luồng (Bài 19–21)',
    color: '#F59E0B',
    bgBadge: 'rgba(245, 158, 11, 0.2)',
    textBadge: '#FDE68A',
    palette: ['#FEF3C7', '#FCD34D', '#F59E0B', '#10B981', '#059669'],
  },
  3: {
    name: 'Khu 3',
    title: 'Danh sách & Xâu (Bài 22–25)',
    color: '#FB7185',
    bgBadge: 'rgba(251, 113, 133, 0.2)',
    textBadge: '#FDA4AF',
    palette: ['#FFE4E6', '#FDA4AF', '#FB7185', '#2DD4BF', '#0D9488'],
  },
  4: {
    name: 'Khu 4',
    title: 'Hàm & Phạm vi (Bài 26–28)',
    color: '#818CF8',
    bgBadge: 'rgba(129, 140, 248, 0.2)',
    textBadge: '#C7D2FE',
    palette: ['#EDE9FE', '#C4B5FD', '#818CF8', '#6366F1', '#4F46E5'],
  },
  5: {
    name: 'Khu 5',
    title: 'Bảo trì & Gỡ lỗi (Bài 29–30)',
    color: '#94A3B8',
    bgBadge: 'rgba(148, 163, 184, 0.2)',
    textBadge: '#CBD5E1',
    palette: ['#F1F5F9', '#CBD5E1', '#94A3B8', '#64748B', '#475569'],
  },
};

/** Exact pixel-verified circular pad centers on world_map_25d.webp from step-game-3 */
export const BELT_WAYPOINTS: BeltWaypoint[] = [
  { wp: 0,  xPct: 10.19, yPct: 87.22 }, // Bài 16
  { wp: 1,  xPct: 19.07, yPct: 77.95 }, // Bài 17
  { wp: 2,  xPct: 27.53, yPct: 68.54 }, // Bài 18
  { wp: 3,  xPct: 23.98, yPct: 54.49 }, // Trạm thưởng Khu 1
  { wp: 4,  xPct: 20.87, yPct: 41.44 }, // Khúc cua lên Khu 2
  { wp: 5,  xPct: 29.34, yPct: 32.52 }, // Bài 19
  { wp: 6,  xPct: 39.33, yPct: 24.90 }, // Bài 20
  { wp: 7,  xPct: 49.20, yPct: 32.25 }, // Bài 21
  { wp: 8,  xPct: 54.85, yPct: 41.84 }, // Trạm thưởng Khu 2
  { wp: 9,  xPct: 49.86, yPct: 50.44 }, // Khúc cua xuống Khu 3
  { wp: 10, xPct: 44.68, yPct: 59.73 }, // Bài 22
  { wp: 11, xPct: 50.44, yPct: 69.48 }, // Cầu băng tải Khu 3
  { wp: 12, xPct: 56.93, yPct: 76.41 }, // Bài 23
  { wp: 13, xPct: 66.00, yPct: 83.01 }, // Bài 24
  { wp: 14, xPct: 76.07, yPct: 75.10 }, // Đường ray toa chữ
  { wp: 15, xPct: 83.53, yPct: 63.86 }, // Bài 25
  { wp: 16, xPct: 77.48, yPct: 53.28 }, // Trạm thưởng Khu 3
  { wp: 17, xPct: 69.14, yPct: 44.71 }, // Bài 26
  { wp: 18, xPct: 66.46, yPct: 32.39 }, // Bài 27
  { wp: 19, xPct: 76.07, yPct: 24.47 }, // Bài 28
  { wp: 20, xPct: 84.15, yPct: 29.98 }, // Bài 29 (Chờ mở)
  { wp: 21, xPct: 92.92, yPct: 39.61 }, // Bài 30 (Chờ mở)
];

export const BONUS_PADS: BonusPadNode[] = [
  { wp: 3,  zone: 1, label: 'Thưởng Khu 1' },
  { wp: 8,  zone: 2, label: 'Thưởng Khu 2' },
  { wp: 16, zone: 3, label: 'Thưởng Khu 3' },
];

export const MAP_BOT_SCALE = 0.56;
