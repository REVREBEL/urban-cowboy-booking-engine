export const ROOM_IMAGE_ASSETS = {
  LODGE_PENTHOUSE_LIVING_ROOM:
    "https://res.cloudinary.com/revrebel/image/upload/v1790025065/cowboy/The_Lodge_Penthouse_Living_Room_hlnr33.jpg",
  LODGE_PENTHOUSE_BEDROOM:
    "https://res.cloudinary.com/revrebel/image/upload/v1790025051/cowboy/The_Lodge_Penthouse_001_owujhh.jpg",
  WALDEN_SUNRISE_BATHING_SUITE:
    "https://res.cloudinary.com/revrebel/image/upload/v1790024989/cowboy/Walden_Haus_Sunrise_Bathing_Suite_kg5m9s.jpg",
  WALDEN_FOREST_BATHING_SUITE:
    "https://res.cloudinary.com/revrebel/image/upload/v1790024980/cowboy/Walden_Haus_Forest_Bathing_Suite_Long_Angle_Door_Open_r9rukz.jpg",
  ALPINE_PENTHOUSE_COPPER_TUB:
    "https://res.cloudinary.com/revrebel/image/upload/v1790024900/cowboy/Alpine_Penthouse_Copper_Soaking_Tub_qx9apf.jpg",
  ALPINE_HEADBOARD:
    "https://res.cloudinary.com/revrebel/image/upload/v1790024888/cowboy/Alpine_Headboard_xh3syd.jpg",
  ALPINE_BATHING_SUITE:
    "https://res.cloudinary.com/revrebel/image/upload/v1790024884/cowboy/Alpine_Bathing_Suite_wosvih.jpg",
  CABIN_BEDS:
    "https://res.cloudinary.com/revrebel/image/upload/v1791950143/cowboy/Cabin_Haus_Rooms_001_yzucui.jpg",
  CABIN_SITTING_AREA_SOAKING_TUB:
    "https://res.cloudinary.com/revrebel/image/upload/v1791950143/cowboy/Cabin_003_bpppqa.jpg",
  CABIN_SIDE_VIEW_SITTING_AREA:
    "https://res.cloudinary.com/revrebel/image/upload/v1791950073/cowboy/001_-_Grand_Cabin_-_Premium_bedding_down_comforters_memory_foam_beds_minibar_a2f8f641_dmxkxh.jpg",
} as const;

export function getRoomImagesByRoomId(roomId: string): string[] {
  switch (roomId) {
    case "alpine-bathing-suite-den":
      return [ROOM_IMAGE_ASSETS.ALPINE_HEADBOARD, ROOM_IMAGE_ASSETS.ALPINE_BATHING_SUITE, ROOM_IMAGE_ASSETS.ALPINE_PENTHOUSE_COPPER_TUB];
    case "alpine-penthouse":
    case "alpine-penthouse-bathing-suite":
      return [ROOM_IMAGE_ASSETS.ALPINE_PENTHOUSE_COPPER_TUB, ROOM_IMAGE_ASSETS.ALPINE_HEADBOARD, ROOM_IMAGE_ASSETS.ALPINE_BATHING_SUITE];
    case "alpine-bathing-suite":
      return [ROOM_IMAGE_ASSETS.ALPINE_BATHING_SUITE, ROOM_IMAGE_ASSETS.ALPINE_HEADBOARD, ROOM_IMAGE_ASSETS.ALPINE_PENTHOUSE_COPPER_TUB];
    case "walden-forest-bathing":
    case "walden-forest-bathing-suite":
      return [ROOM_IMAGE_ASSETS.WALDEN_FOREST_BATHING_SUITE, ROOM_IMAGE_ASSETS.WALDEN_SUNRISE_BATHING_SUITE, ROOM_IMAGE_ASSETS.ALPINE_BATHING_SUITE];
    case "walden-king":
      return [ROOM_IMAGE_ASSETS.WALDEN_SUNRISE_BATHING_SUITE, ROOM_IMAGE_ASSETS.WALDEN_FOREST_BATHING_SUITE, ROOM_IMAGE_ASSETS.ALPINE_HEADBOARD];
    case "lodge-penthouse":
    case "lodge-penthouse-suite":
      return [ROOM_IMAGE_ASSETS.LODGE_PENTHOUSE_BEDROOM, ROOM_IMAGE_ASSETS.LODGE_PENTHOUSE_LIVING_ROOM, ROOM_IMAGE_ASSETS.ALPINE_PENTHOUSE_COPPER_TUB];
    case "lodge-three-bedroom":
    case "lodge-3-bedroom-suite":
      return [ROOM_IMAGE_ASSETS.LODGE_PENTHOUSE_LIVING_ROOM, ROOM_IMAGE_ASSETS.LODGE_PENTHOUSE_BEDROOM, ROOM_IMAGE_ASSETS.ALPINE_HEADBOARD];
    case "lodge-king":
      return [ROOM_IMAGE_ASSETS.LODGE_PENTHOUSE_BEDROOM, ROOM_IMAGE_ASSETS.LODGE_PENTHOUSE_LIVING_ROOM, ROOM_IMAGE_ASSETS.ALPINE_BATHING_SUITE];
    case "cabin":
      return [ROOM_IMAGE_ASSETS.CABIN_BEDS, ROOM_IMAGE_ASSETS.CABIN_SITTING_AREA_SOAKING_TUB, ROOM_IMAGE_ASSETS.CABIN_SIDE_VIEW_SITTING_AREA];
    default:
      return [ROOM_IMAGE_ASSETS.ALPINE_BATHING_SUITE, ROOM_IMAGE_ASSETS.WALDEN_FOREST_BATHING_SUITE, ROOM_IMAGE_ASSETS.LODGE_PENTHOUSE_BEDROOM];
  }
}
