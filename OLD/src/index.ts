// Load the canonical theme for consumers importing the component barrel.
import './styles.css';
export { BookingProvider } from './state/booking';

export { RoomDetailModal } from './components/rooms/RoomDetailModal';
export type { RoomDetailModalProps } from './components/rooms/RoomDetailModal';
export { Button, buttonVariants } from './components/ui/Button';
export type { ButtonProps, ButtonStyle, ButtonVariant, ButtonColor, ButtonSize, TextCase } from './components/ui/Button';
export { Dialog, DialogPortal, DialogClose, DialogTrigger } from './components/ui/dialog';
export { GuestReviewQuoteCard } from './components/rooms/GuestReviewQuoteCard';
export type { GuestReviewQuoteCardProps } from './components/rooms/GuestReviewQuoteCard';
export type { RoomType, SearchCriteria } from './types';
export type { RoomTypeCmsReview } from './types/room-type-cms';
export { cn } from './lib/utils';
export { MultiRoomViewList } from './components/rooms/RoomTypeList';
export type { RoomTypeListProps } from './components/rooms/RoomTypeList';
export { MultiRoomViewListItem } from './components/rooms/MultiRoomViewListItem';
export type { RoomListItemProps, RoomListItemLayout } from './components/rooms/MultiRoomViewListItem';
export { GuestCounter } from './components/booking/search/GuestCounter';
export type { GuestCounterProps } from './components/booking/search/GuestCounter';
export { DateWheelPicker } from './components/booking/search/DateWheelPicker';
export type { DateWheelPickerProps } from './components/booking/search/DateWheelPicker';
export { Switch } from './components/ui/switch';
export type { SwitchProps } from './components/ui/switch';
export { NightsWheelPicker } from "./components/booking/search/NightsWheelPicker";
export type { NightsWheelPickerProps } from "./components/booking/search/NightsWheelPicker";

export { WheelColumn } from "./components/booking/search/WheelColumn";
export type { WheelColumnProps } from "./components/booking/search/WheelColumn";

export { InlineDateRangePicker } from "./components/booking/search/InlineDateRangePicker";
export type { InlineDateRangePickerProps, DailyRate } from "./components/booking/search/InlineDateRangePicker";
