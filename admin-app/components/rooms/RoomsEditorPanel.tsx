"use client";

import React, { useCallback, useEffect, useState, useMemo, useRef } from "react";
import type { DashboardApi } from "../../../src/dashboard/api.ts";
import { useAdminProperty } from "../../lib/property-context.tsx";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "../ui/tabs.tsx";
import { Button } from "../ui/button.tsx";
import { Card, CardContent, CardHeader } from "../ui/card.tsx";
import { HumanSelect } from "../ui/human-select.tsx";
import { MediaAssetPicker } from "../media/media-asset-picker.tsx";
import {
  Bed,
  Building,
  Calendar,
  CheckCircle2,
  ChevronRight,
  Eye,
  FileText,
  Heart,
  Image,
  Info,
  Layers,
  Lock,
  Plus,
  RefreshCw,
  Search,
  Shield,
  Sparkles,
  Star,
  Trash2,
  Upload,
  User,
  Users,
  X,
  AlertCircle,
} from "lucide-react";

export interface RoomsEditorPanelProps {
  api: DashboardApi;
}

interface RoomSummary {
  id: string;
  location_id: string;
  name: string;
  full_name: string | null;
  short_name: string | null;
  name_split_2: string | null;
  slug: string | null;
  active: number;
  square_feet: number | null;
  number_of_beds: number;
  number_of_bedrooms: number;
  building_id: string | null;
  building_name: string;
  room_class_id: string | null;
  room_class_name: string;
  bed_type_id: string | null;
  bed_type_name: string;
  group_id: string | null;
  group_name: string;
  mews_room_category_id: string | null;
  publication_state: "draft" | "published" | "archived";
  published_at: string | null;
  unit_count: number;
  photo_count: number;
}

interface RoomLookups {
  properties: Array<{ id: string; name: string; code: string; slug?: string }>;
  buildings: Array<{ id: string; property_id?: string; location_id?: string; name: string; code: string; slug?: string; sort_order?: number }>;
  roomClasses: Array<{ id: string; name: string; code: string; sort_order?: number }>;
  bedTypes: Array<{ id: string; name: string; code: string; description?: string | null; sort_order?: number }>;
  roomTypeGroups: Array<{ id: string; location_id?: string; name: string; code: string; description: string | null; section_status?: string }>;
  reviewSources: Array<{ id: string; name: string; code: string; sort_order?: number }>;
  matchInterests: Array<{ id: string; name: string; code: string; sort_order?: number }>;
  amenities: Array<{ id: string; name: string; category: string; icon_name: string | null }>;
  policies: Array<{ id: string; name: string; policy_type?: string; type_id?: string; description?: string | null; short_description?: string | null; summary_text?: string | null }>;
  physicalRooms?: Array<{ id: string; location_id?: string; name: string; inventory_kind?: string; room_type_id?: string; room_type_name?: string }>;
}

export function RoomsEditorPanel({ api }: RoomsEditorPanelProps) {
  const { currentProperty, tenantId, canEdit = true } = useAdminProperty();

  const [lookups, setLookups] = useState<RoomLookups | null>(null);
  const [rooms, setRooms] = useState<RoomSummary[]>([]);
  const [selectedRoomId, setSelectedRoomId] = useState<string | null>(null);
  const [roomDetail, setRoomDetail] = useState<any | null>(null);

  const [searchFilter, setSearchFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [viewMode, setViewMode] = useState<"cards" | "list">("cards");
  const [sort, setSort] = useState<"asc" | "desc">("asc");
  const detailRequest = useRef(0);
  const [activeTab, setActiveTab] = useState<"details" | "photos" | "amenities" | "policies" | "reviews" | "matching">("details");

  const [loading, setLoading] = useState(true);
  const [detailLoading, setDetailLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ tone: "success" | "error"; message: string } | null>(null);

  // Editable form state for Details tab
  const [detailsForm, setDetailsForm] = useState({
    name: "",
    full_name: "",
    short_name: "",
    name_split_2: "",
    slug: "",
    short_description: "",
    long_description: "",
    benefit_statement: "",
    building_id: "",
    room_class_id: "",
    bed_type_id: "",
    group_id: "",
    square_feet: 0,
    number_of_beds: 1,
    number_of_bedrooms: 1,
    active: 1,
  });

  // Physical unit form
  const [newUnitNumber, setNewUnitNumber] = useState("");
  const [newUnitInventoryKind, setNewUnitInventoryKind] = useState<"physical-room" | "component-room">("physical-room");

  // Component form
  const [newCompParentUnitId, setNewCompParentUnitId] = useState("");
  const [newCompChildUnitId, setNewCompChildUnitId] = useState("");

  // Photos state
  const [photosList, setPhotosList] = useState<any[]>([]);
  const [newPhotoAssetId, setNewPhotoAssetId] = useState("");

  // Amenities state
  const [amenitiesList, setAmenitiesList] = useState<any[]>([]);
  const [selectedAmenityIdToAdd, setSelectedAmenityIdToAdd] = useState("");

  // Policies state
  const [policiesList, setPoliciesList] = useState<any[]>([]);
  const [selectedPolicyIdToAdd, setSelectedPolicyIdToAdd] = useState("");

  // Reviews state
  const [reviewsList, setReviewsList] = useState<any[]>([]);
  const [editingReview, setEditingReview] = useState<any | null>(null);
  const [reviewDialogMode, setReviewDialogMode] = useState<"add" | "edit" | null>(null);
  const [reviewForm, setReviewForm] = useState({
    reviewerName: "",
    quote: "",
    reviewSourceId: "",
    reviewDate: new Date().toISOString().slice(0, 10),
    status: "published",
  });

  // Matching state
  const [matchingProfile, setMatchingProfile] = useState({
    tagline: "",
    description: "",
    dogPolicy: "unknown",
    agePolicy: "none",
  });
  const [partyScores, setPartyScores] = useState({
    partner: 5,
    friends: 4,
    family: 2,
    solo: 4,
  });
  const [featuresState, setFeaturesState] = useState({
    indoorTub: false,
    outdoorSoak: false,
    privateDeck: false,
    scenicView: false,
    ownPlace: false,
    simpleCozy: false,
    heatedFloors: false,
    fireplace: false,
    fullKitchen: false,
    separateLivingRoom: false,
  });
  const [interestScoresState, setInterestScoresState] = useState<any[]>([]);

  // 1. Fetch Lookups & Rooms
  const loadData = useCallback(async () => {
    setLoading(true);
    setFeedback(null);
    try {
      const [lookupsRes, roomsRes] = await Promise.all([
        api.get<RoomLookups>("/api/admin/room-lookups"),
        api.get<{ items: RoomSummary[] }>("/api/admin/rooms", { detailed: "true" }),
      ]);
      setLookups(lookupsRes);
      setRooms(roomsRes.items || []);

      if (roomsRes.items && roomsRes.items.length > 0) {
        setSelectedRoomId(prev => (prev && roomsRes.items.some(r => r.id === prev) ? prev : null));
      } else {
        setSelectedRoomId(null);
      }
    } catch (err: any) {
      setFeedback({
        tone: "error",
        message: err?.message || "Failed to load room catalog data.",
      });
    } finally {
      setLoading(false);
    }
  }, [api]);

  useEffect(() => {
    loadData();
  }, [loadData, currentProperty.id]);

  // 2. Fetch Selected Room Detail
  const loadRoomDetail = useCallback(async (roomId: string) => {
    const request = ++detailRequest.current;
    setDetailLoading(true);
    try {
      const data = await api.get<any>(`/api/admin/rooms/${encodeURIComponent(roomId)}`);
      if (request !== detailRequest.current) return;
      setRoomDetail(data);

      const r = data.room;
      setDetailsForm({
        name: r.name || "",
        full_name: r.full_name || "",
        short_name: r.short_name || "",
        name_split_2: r.name_split_2 || "",
        slug: r.slug || "",
        short_description: r.short_description || "",
        long_description: r.long_description || "",
        benefit_statement: r.benefit_statement || "",
        building_id: r.building_id || "",
        room_class_id: r.room_class_id || "",
        bed_type_id: r.bed_type_id || "",
        group_id: r.group_id || "",
        square_feet: r.square_feet || 0,
        number_of_beds: r.number_of_beds ?? r.bed_count ?? 1,
        number_of_bedrooms: r.number_of_bedrooms ?? r.bedroom_count ?? 1,
        active: r.active !== undefined ? r.active : 1,
      });

      setPhotosList(data.photos || []);
      setAmenitiesList(data.amenities || []);
      setPoliciesList(data.policies || []);
      setReviewsList(data.reviews || []);

      if (data.matching) {
        setMatchingProfile({
          tagline: data.matching.profile?.tagline || "",
          description: data.matching.profile?.description || "",
          dogPolicy: data.matching.profile?.dogPolicy || data.matching.profile?.dog_policy || "unknown",
          agePolicy: data.matching.profile?.agePolicy || data.matching.profile?.age_policy || "none",
        });
        setPartyScores({
          partner: data.matching.partyScores?.partner ?? 5,
          friends: data.matching.partyScores?.friends ?? 4,
          family: data.matching.partyScores?.family ?? 2,
          solo: data.matching.partyScores?.solo ?? 4,
        });
        setFeaturesState({
          indoorTub: !!data.matching.features?.indoorTub,
          outdoorSoak: !!data.matching.features?.outdoorSoak,
          privateDeck: !!data.matching.features?.privateDeck,
          scenicView: !!data.matching.features?.scenicView,
          ownPlace: !!data.matching.features?.ownPlace,
          simpleCozy: !!data.matching.features?.simpleCozy,
          heatedFloors: !!data.matching.features?.heatedFloors,
          fireplace: !!data.matching.features?.fireplace,
          fullKitchen: !!data.matching.features?.fullKitchen,
          separateLivingRoom: !!data.matching.features?.separateLivingRoom,
        });
        setInterestScoresState(data.matching.interestScores || []);
      }
    } catch (err: any) {
      if (request !== detailRequest.current) return;
      setFeedback({
        tone: "error",
        message: err?.message || "Failed to load room details.",
      });
    } finally {
      if (request === detailRequest.current) setDetailLoading(false);
    }
  }, [api]);

  useEffect(() => {
    if (selectedRoomId) {
      setRoomDetail(null);
      loadRoomDetail(selectedRoomId);
    } else {
      detailRequest.current++;
      setRoomDetail(null);
      setDetailLoading(false);
    }
  }, [selectedRoomId, loadRoomDetail]);

  // Filtered rooms list for navigation
  const filteredRooms = useMemo(() => {
    return rooms.filter(room => {
      if (statusFilter !== "all" && room.publication_state !== statusFilter) return false;
      if (searchFilter.trim()) {
        const query = searchFilter.toLowerCase();
        const matchesName = room.name.toLowerCase().includes(query);
        const matchesGroup = (room.group_name || "").toLowerCase().includes(query);
        const matchesBuilding = (room.building_name || "").toLowerCase().includes(query);
        return matchesName || matchesGroup || matchesBuilding;
      }
      return true;
    }).sort((a, b) => sort === "asc" ? a.name.localeCompare(b.name) : b.name.localeCompare(a.name));
  }, [rooms, statusFilter, searchFilter, sort]);

  // 3. Handlers for Details Tab
  const handleSaveDetails = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedRoomId) return;
    setSaving(true);
    setFeedback(null);
    try {
      await api.patch(`/api/admin/rooms/${encodeURIComponent(selectedRoomId)}`, detailsForm);
      setFeedback({ tone: "success", message: "Room details saved successfully." });
      await loadRoomDetail(selectedRoomId);
      // Refresh room item in list
      setRooms(prev =>
        prev.map(r =>
          r.id === selectedRoomId
            ? {
                ...r,
                name: detailsForm.name,
                full_name: detailsForm.full_name,
                short_name: detailsForm.short_name,
                active: detailsForm.active,
                building_id: detailsForm.building_id,
                room_class_id: detailsForm.room_class_id,
                bed_type_id: detailsForm.bed_type_id,
                group_id: detailsForm.group_id,
                square_feet: detailsForm.square_feet,
                number_of_beds: detailsForm.number_of_beds,
                number_of_bedrooms: detailsForm.number_of_bedrooms,
              }
            : r,
        ),
      );
    } catch (err: any) {
      setFeedback({ tone: "error", message: err?.message || "Failed to update room details." });
    } finally {
      setSaving(false);
    }
  };

  // Add Physical Unit
  const handleAddPhysicalUnit = async () => {
    if (!selectedRoomId || !newUnitNumber.trim()) return;
    try {
      await api.post(`/api/admin/rooms/${encodeURIComponent(selectedRoomId)}/physical-rooms`, {
        name: newUnitNumber.trim(),
        inventory_kind: newUnitInventoryKind,
      });
      setNewUnitNumber("");
      await loadRoomDetail(selectedRoomId);
      setFeedback({ tone: "success", message: `Unit ${newUnitNumber} added.` });
    } catch (err: any) {
      setFeedback({ tone: "error", message: err?.message || "Failed to add physical unit." });
    }
  };

  // Delete Physical Unit
  const handleDeletePhysicalUnit = async (unitId: string) => {
    if (!selectedRoomId) return;
    try {
      await api.delete(`/api/admin/rooms/${encodeURIComponent(selectedRoomId)}/physical-rooms/${encodeURIComponent(unitId)}`);
      await loadRoomDetail(selectedRoomId);
      setFeedback({ tone: "success", message: "Physical unit removed." });
    } catch (err: any) {
      setFeedback({ tone: "error", message: err?.message || "Failed to delete physical unit." });
    }
  };

  // Add Room Component
  const handleAddComponent = async () => {
    if (!selectedRoomId || !newCompParentUnitId || !newCompChildUnitId) return;
    try {
      await api.post(`/api/admin/rooms/${encodeURIComponent(selectedRoomId)}/components`, {
        parent_room_id: newCompParentUnitId,
        component_room_id: newCompChildUnitId,
      });
      setNewCompChildUnitId("");
      await loadRoomDetail(selectedRoomId);
      setFeedback({ tone: "success", message: "Room space component added." });
    } catch (err: any) {
      setFeedback({ tone: "error", message: err?.message || "Failed to add room component." });
    }
  };

  // Delete Room Component
  const handleDeleteComponent = async (parentRoomId: string, compId: string) => {
    if (!selectedRoomId) return;
    try {
      await api.delete(`/api/admin/rooms/${encodeURIComponent(selectedRoomId)}/components/${encodeURIComponent(parentRoomId)}/${encodeURIComponent(compId)}`);
      await loadRoomDetail(selectedRoomId);
      setFeedback({ tone: "success", message: "Component removed." });
    } catch (err: any) {
      setFeedback({ tone: "error", message: err?.message || "Failed to remove component." });
    }
  };

  // 4. Photos Handlers
  const handleSavePhotos = async () => {
    if (!selectedRoomId) return;
    setSaving(true);
    setFeedback(null);
    try {
      await api.put(`/api/admin/rooms/${encodeURIComponent(selectedRoomId)}/photos`, {
        items: photosList.map((p, idx) => ({
          id: p.placementId && !p.placementId.startsWith("temp-") ? p.placementId : (p.id && !p.id.startsWith("temp-") ? p.id : undefined),
          mediaAssetId: p.mediaAssetId,
          displayOrder: idx + 1,
          excluded: !!p.excluded,
          caption: p.caption || "",
          altText: p.altText || "",
        })),
      });
      setFeedback({ tone: "success", message: "Photo gallery updated successfully." });
      await loadRoomDetail(selectedRoomId);
    } catch (err: any) {
      setFeedback({ tone: "error", message: err?.message || "Failed to update photos." });
    } finally {
      setSaving(false);
    }
  };

  const handleAddPhotoPlacement = () => {
    if (!newPhotoAssetId.trim()) return;
    setPhotosList(prev => [
      ...prev,
      {
        placementId: `temp-${Date.now()}`,
        mediaAssetId: newPhotoAssetId.trim(),
        displayOrder: prev.length + 1,
        excluded: false,
        caption: "",
        altText: "",
        filename: newPhotoAssetId.trim(),
        sourceUrl: null,
      },
    ]);
    setNewPhotoAssetId("");
  };

  const handleRemovePhotoPlacement = (index: number) => {
    setPhotosList(prev => prev.filter((_, i) => i !== index));
  };

  const handleMovePhoto = (index: number, direction: "up" | "down") => {
    const targetIndex = direction === "up" ? index - 1 : index + 1;
    if (targetIndex < 0 || targetIndex >= photosList.length) return;
    setPhotosList(prev => {
      const copy = [...prev];
      const item = copy[index];
      copy[index] = copy[targetIndex];
      copy[targetIndex] = item;
      return copy;
    });
  };

  // 5. Amenities Handlers
  const handleSaveAmenities = async () => {
    if (!selectedRoomId) return;
    setSaving(true);
    setFeedback(null);
    try {
      await api.put(`/api/admin/rooms/${encodeURIComponent(selectedRoomId)}/amenities`, {
        items: amenitiesList.map((a, idx) => ({
          amenityId: a.amenityId,
          displayOrder: idx + 1,
          excluded: !!a.excluded,
        })),
      });
      setFeedback({ tone: "success", message: "Amenities assignments saved successfully." });
      await loadRoomDetail(selectedRoomId);
    } catch (err: any) {
      setFeedback({ tone: "error", message: err?.message || "Failed to update amenities." });
    } finally {
      setSaving(false);
    }
  };

  const handleAddAmenity = () => {
    if (!selectedAmenityIdToAdd) return;
    const lookupItem = lookups?.amenities.find(a => a.id === selectedAmenityIdToAdd);
    if (!lookupItem) return;
    if (amenitiesList.some(a => a.amenityId === selectedAmenityIdToAdd)) {
      setFeedback({ tone: "error", message: "Amenity is already assigned to this room." });
      return;
    }
    setAmenitiesList(prev => [
      ...prev,
      {
        roomAmenityId: `temp-${Date.now()}`,
        amenityId: lookupItem.id,
        name: lookupItem.name,
        category: lookupItem.category,
        displayOrder: prev.length + 1,
        excluded: false,
        autoIncluded: false,
        iconName: lookupItem.icon_name,
      },
    ]);
    setSelectedAmenityIdToAdd("");
  };

  const handleRemoveAmenity = (index: number) => {
    setAmenitiesList(prev => prev.filter((_, i) => i !== index));
  };

  const handleMoveAmenity = (index: number, direction: "up" | "down") => {
    const targetIndex = direction === "up" ? index - 1 : index + 1;
    if (targetIndex < 0 || targetIndex >= amenitiesList.length) return;
    setAmenitiesList(prev => {
      const copy = [...prev];
      const item = copy[index];
      copy[index] = copy[targetIndex];
      copy[targetIndex] = item;
      return copy;
    });
  };

  const handleToggleAmenityExcluded = (index: number) => {
    setAmenitiesList(prev =>
      prev.map((a, i) => (i === index ? { ...a, excluded: !a.excluded } : a)),
    );
  };

  // 6. Policies Handlers
  const handleSavePolicies = async () => {
    if (!selectedRoomId) return;
    setSaving(true);
    setFeedback(null);
    try {
      await api.put(`/api/admin/rooms/${encodeURIComponent(selectedRoomId)}/policies`, {
        items: policiesList.map((p, idx) => ({
          policyId: p.policyId,
          displayOrder: idx + 1,
        })),
      });
      setFeedback({ tone: "success", message: "Policies saved successfully." });
      await loadRoomDetail(selectedRoomId);
    } catch (err: any) {
      setFeedback({ tone: "error", message: err?.message || "Failed to update policies." });
    } finally {
      setSaving(false);
    }
  };

  const handleAddPolicy = () => {
    if (!selectedPolicyIdToAdd) return;
    const lookupItem = lookups?.policies.find(p => p.id === selectedPolicyIdToAdd);
    if (!lookupItem) return;
    if (policiesList.some(p => p.policyId === selectedPolicyIdToAdd)) {
      setFeedback({ tone: "error", message: "Policy is already assigned to this room." });
      return;
    }
    setPoliciesList(prev => [
      ...prev,
      {
        roomPolicyId: `temp-${Date.now()}`,
        policyId: lookupItem.id,
        name: lookupItem.name,
        policyType: lookupItem.policy_type || lookupItem.type_id || "room_type",
        description: lookupItem.description || lookupItem.short_description || lookupItem.summary_text || "",
        displayOrder: prev.length + 1,
      },
    ]);
    setSelectedPolicyIdToAdd("");
  };

  const handleRemovePolicy = (index: number) => {
    setPoliciesList(prev => prev.filter((_, i) => i !== index));
  };

  const handleMovePolicy = (index: number, direction: "up" | "down") => {
    const targetIndex = direction === "up" ? index - 1 : index + 1;
    if (targetIndex < 0 || targetIndex >= policiesList.length) return;
    setPoliciesList(prev => {
      const copy = [...prev];
      const item = copy[index];
      copy[index] = copy[targetIndex];
      copy[targetIndex] = item;
      return copy;
    });
  };

  // 7. Reviews Handlers
  const handleOpenAddReview = () => {
    setReviewForm({
      reviewerName: "",
      quote: "",
      reviewSourceId: lookups?.reviewSources[0]?.id || "",
      reviewDate: new Date().toISOString().slice(0, 10),
      status: "published",
    });
    setEditingReview(null);
    setReviewDialogMode("add");
  };

  const handleOpenEditReview = (rev: any) => {
    setReviewForm({
      reviewerName: rev.reviewerName || "",
      quote: rev.quote || "",
      reviewSourceId: rev.reviewSourceId || rev.review_source || "",
      reviewDate: rev.reviewDate ? rev.reviewDate.slice(0, 10) : new Date().toISOString().slice(0, 10),
      status: rev.status || "published",
    });
    setEditingReview(rev);
    setReviewDialogMode("edit");
  };

  const handleSaveReview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedRoomId) return;
    setSaving(true);
    setFeedback(null);
    try {
      if (reviewDialogMode === "add") {
        await api.post(`/api/admin/rooms/${encodeURIComponent(selectedRoomId)}/reviews`, reviewForm);
        setFeedback({ tone: "success", message: "Review created." });
      } else if (reviewDialogMode === "edit" && editingReview) {
        await api.patch(`/api/admin/rooms/${encodeURIComponent(selectedRoomId)}/reviews/${encodeURIComponent(editingReview.id)}`, reviewForm);
        setFeedback({ tone: "success", message: "Review updated." });
      }
      setReviewDialogMode(null);
      await loadRoomDetail(selectedRoomId);
    } catch (err: any) {
      setFeedback({ tone: "error", message: err?.message || "Failed to save review." });
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteReview = async (reviewId: string) => {
    if (!selectedRoomId) return;
    try {
      await api.delete(`/api/admin/rooms/${encodeURIComponent(selectedRoomId)}/reviews/${encodeURIComponent(reviewId)}`);
      setFeedback({ tone: "success", message: "Review deleted." });
      await loadRoomDetail(selectedRoomId);
    } catch (err: any) {
      setFeedback({ tone: "error", message: err?.message || "Failed to delete review." });
    }
  };

  // 8. Matching Handlers
  const handleSaveMatching = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedRoomId) return;
    setSaving(true);
    setFeedback(null);
    try {
      await api.put(`/api/admin/rooms/${encodeURIComponent(selectedRoomId)}/matching`, {
        profile: matchingProfile,
        partyScores,
        features: featuresState,
        interestScores: interestScoresState.map(item => ({
          interestId: item.interestId,
          score: Number(item.score) || 0,
          basis: item.basis || null,
          reason: item.reason || null,
        })),
      });
      setFeedback({ tone: "success", message: "Room matching profile saved successfully." });
      await loadRoomDetail(selectedRoomId);
    } catch (err: any) {
      setFeedback({ tone: "error", message: err?.message || "Failed to save matching profile." });
    } finally {
      setSaving(false);
    }
  };

  // 9. Publish Handler
  const handlePublishRoom = async (state: "draft" | "published" | "archived") => {
    if (!selectedRoomId) return;
    setSaving(true);
    setFeedback(null);
    try {
      await api.post(`/api/admin/rooms/${encodeURIComponent(selectedRoomId)}/publish`, { state });
      setFeedback({ tone: "success", message: `Room marked as ${state}.` });
      await loadRoomDetail(selectedRoomId);
      setRooms(prev =>
        prev.map(r => (r.id === selectedRoomId ? { ...r, publication_state: state } : r)),
      );
    } catch (err: any) {
      setFeedback({ tone: "error", message: err?.message || "Failed to update publication status." });
    } finally {
      setSaving(false);
    }
  };

  // Lookups dictionaries for HumanSelect
  const buildingOptions = useMemo(() => {
    if (!lookups) return [];
    return lookups.buildings.map(b => ({
      value: b.id,
      label: b.name,
      description: b.code || b.slug ? `Code: ${b.code || b.slug}` : undefined,
    }));
  }, [lookups]);

  const roomClassOptions = useMemo(() => {
    if (!lookups) return [];
    return lookups.roomClasses.map(c => ({
      value: c.id,
      label: c.name,
      description: c.code ? `Code: ${c.code}` : undefined,
    }));
  }, [lookups]);

  const bedTypeOptions = useMemo(() => {
    if (!lookups) return [];
    return lookups.bedTypes.map(b => ({
      value: b.id,
      label: b.name,
      description: b.description || (b.code ? `Code: ${b.code}` : undefined),
    }));
  }, [lookups]);

  const groupOptions = useMemo(() => {
    if (!lookups) return [];
    return lookups.roomTypeGroups.map(g => ({
      value: g.id,
      label: g.name,
      description: g.description ? `Status: ${g.description}` : (g.code ? `Code: ${g.code}` : undefined),
    }));
  }, [lookups]);

  const selectedRoom = rooms.find(r => r.id === selectedRoomId);

  return (
    <div className="flex flex-col gap-6">
      {/* Top Banner / Feedback */}
      {feedback && (
        <div
          role="status"
          className={`flex items-center justify-between gap-3 px-4 py-3 rounded-lg border text-sm ${
            feedback.tone === "success"
              ? "bg-accent/20 text-foreground border-border"
              : "bg-destructive/10 text-destructive border-destructive/20"
          }`}
        >
          <div className="flex items-center gap-2">
            {feedback.tone === "success" ? (
              <CheckCircle2 className="h-4 w-4 shrink-0" />
            ) : (
              <AlertCircle className="h-4 w-4 shrink-0" />
            )}
            <span>{feedback.message}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-muted-foreground hover:text-foreground"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {!selectedRoomId ? (
        <section aria-label="Room collection" className="space-y-4">
          <div className="flex flex-wrap items-end gap-3">
            <label className="min-w-0 flex-1 basis-full space-y-1 md:basis-56">
              <span className="block text-sm font-medium">Search</span>
              <input type="search" placeholder="Search rooms..." value={searchFilter} onChange={e => setSearchFilter(e.target.value)} className="w-full min-w-0 border border-border bg-background px-3 py-2 text-sm" />
            </label>
            <label className="space-y-1">
              <span className="block text-sm font-medium">Status</span>
              <select value={statusFilter} onChange={e => setStatusFilter(e.target.value)} className="border border-border bg-background px-3 py-2 text-sm">
                {["all", "published", "draft", "archived"].map(status => <option key={status} value={status}>{status === "all" ? "All statuses" : status.charAt(0).toUpperCase() + status.slice(1)}</option>)}
              </select>
            </label>
            <label className="space-y-1">
              <span className="block text-sm font-medium">Sort</span>
              <select value={sort} onChange={e => setSort(e.target.value as "asc" | "desc")} className="border border-border bg-background px-3 py-2 text-sm">
                <option value="asc">Name A–Z</option><option value="desc">Name Z–A</option>
              </select>
            </label>
            <div role="group" aria-label="Room collection layout" className="flex">
              <Button variant={viewMode === "cards" ? "secondary" : "outline"} aria-pressed={viewMode === "cards"} onClick={() => setViewMode("cards")}>Cards</Button>
              <Button variant={viewMode === "list" ? "secondary" : "outline"} aria-pressed={viewMode === "list"} onClick={() => setViewMode("list")}>List</Button>
            </div>
            <Button variant="outline" disabled title="Room types are created in Mews and synchronized into the booking engine"><Plus className="h-4 w-4" /> Add room</Button>
          </div>
          <p className="text-sm text-muted-foreground" role="status">{loading ? "Loading rooms…" : `${filteredRooms.length} of ${rooms.length} items`}</p>
          {!loading && filteredRooms.length === 0 && <Card className="rounded-none p-6 text-sm">No rooms match the selected filters.</Card>}
          <div className={viewMode === "cards" ? "grid grid-cols-1 gap-[14px] sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-5" : "divide-y divide-border border border-border"}>
            {filteredRooms.map(room => (
              <button key={room.id} type="button" aria-label={`Open room ${room.name}`}
                onClick={() => { setRoomDetail(null); setDetailLoading(true); setActiveTab("details"); setSelectedRoomId(room.id); }}
                className={viewMode === "cards" ? "min-w-0 border border-border bg-card text-left transition-colors hover:bg-accent/30 focus-visible:ring-2 focus-visible:ring-ring" : "flex w-full flex-wrap items-center justify-between gap-3 bg-card p-4 text-left hover:bg-accent/30"}>
                {viewMode === "cards" && <div className="flex aspect-[16/9] items-center justify-center border-b border-border bg-muted text-xs text-muted-foreground"><Image className="mr-2 h-5 w-5" />{room.photo_count ? `${room.photo_count} photos` : "Room gallery"}</div>}
                <div className="min-w-0 space-y-1 p-4">
                  <p className="font-semibold break-words">{room.name}</p>
                  <p className="text-sm text-muted-foreground">Room type{room.building_name ? ` · ${room.building_name}` : ""}</p>
                  <p className="text-sm capitalize">{room.publication_state || "Unknown"}</p>
                </div>
              </button>
            ))}
          </div>
        </section>
      ) : (
      <div className="min-w-0">
          {!roomDetail ? (
            <div className="py-16 text-center text-muted-foreground">
              {detailLoading ? <><RefreshCw className="h-6 w-6 animate-spin mx-auto mb-3" /><p>Loading room details...</p></> : <p role="alert">Room details could not be loaded.</p>}
              <div className="mt-4"><Button variant="outline" onClick={() => { detailRequest.current++; setSelectedRoomId(null); setRoomDetail(null); }}>Back to room types</Button></div>
            </div>
          ) : (
            <>
              <header className="space-y-2">
                <p className="text-xs text-muted-foreground"><button type="button" disabled={saving} onClick={() => { detailRequest.current++; setSelectedRoomId(null); setRoomDetail(null); }} className="underline underline-offset-4 hover:text-foreground">Room types</button> / {selectedRoom?.name}</p>
                <p className="font-eyebrow text-xs uppercase tracking-wider text-muted-foreground">Room type</p>
                <h2 className="font-heading text-3xl text-foreground break-words">{selectedRoom?.name}</h2>
                <p className="text-sm text-muted-foreground">Manage how this room is presented to guests.</p>
              </header>

              {/* Tabs Navigation */}
              <Tabs value={activeTab} onValueChange={(val: any) => setActiveTab(val)}>
                <TabsList className="mt-5 grid h-auto w-full grid-cols-2 sm:grid-cols-3 xl:grid-cols-6 gap-1 rounded-none border-b border-border bg-transparent p-0 pb-2">
                  <TabsTrigger value="details" className="rounded-none border-b-2 border-transparent text-xs sm:text-sm data-[state=active]:border-primary data-[state=active]:bg-transparent data-[state=active]:shadow-none">Details</TabsTrigger>
                  <TabsTrigger value="photos" className="rounded-none border-b-2 border-transparent text-xs sm:text-sm data-[state=active]:border-primary data-[state=active]:bg-transparent data-[state=active]:shadow-none">Photos ({photosList.length})</TabsTrigger>
                  <TabsTrigger value="amenities" className="rounded-none border-b-2 border-transparent text-xs sm:text-sm data-[state=active]:border-primary data-[state=active]:bg-transparent data-[state=active]:shadow-none">Amenities ({amenitiesList.length})</TabsTrigger>
                  <TabsTrigger value="policies" className="rounded-none border-b-2 border-transparent text-xs sm:text-sm data-[state=active]:border-primary data-[state=active]:bg-transparent data-[state=active]:shadow-none">Policies ({policiesList.length})</TabsTrigger>
                  <TabsTrigger value="reviews" className="rounded-none border-b-2 border-transparent text-xs sm:text-sm data-[state=active]:border-primary data-[state=active]:bg-transparent data-[state=active]:shadow-none">Reviews ({reviewsList.length})</TabsTrigger>
                  <TabsTrigger value="matching" className="rounded-none border-b-2 border-transparent text-xs sm:text-sm data-[state=active]:border-primary data-[state=active]:bg-transparent data-[state=active]:shadow-none">Matching</TabsTrigger>
                </TabsList>

                <div className={`mt-4 grid min-w-0 grid-cols-1 items-start gap-[18px] ${activeTab === "details" ? "xl:grid-cols-[minmax(0,2fr)_minmax(220px,1fr)]" : ""}`}>
                <div className="min-w-0">
                {/* 1. DETAILS TAB */}
                <TabsContent value="details" className="mt-0 space-y-4">
                  <form onSubmit={handleSaveDetails} className="space-y-4">
                    <Card className="rounded-none shadow-none">
                      <CardHeader className="p-[18px] pb-0">
                        <h3 className="font-heading text-lg">Room details</h3>
                        <p className="text-xs text-muted-foreground">Names and descriptions</p>
                      </CardHeader>
                      <CardContent className="space-y-4 p-[18px]">
                    {/* Primary Names */}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div>
                        <label className="block text-xs font-semibold text-foreground mb-1">
                          Display Name *
                        </label>
                        <input
                          type="text"
                          required
                          value={detailsForm.name}
                          onChange={e => setDetailsForm({ ...detailsForm, name: e.target.value })}
                          className="w-full px-3 py-2 text-sm rounded-md border border-input bg-background text-foreground focus:outline-none focus:ring-1 focus:ring-ring"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-foreground mb-1">
                          Full Name
                        </label>
                        <input
                          type="text"
                          value={detailsForm.full_name}
                          onChange={e => setDetailsForm({ ...detailsForm, full_name: e.target.value })}
                          className="w-full px-3 py-2 text-sm rounded-md border border-input bg-background text-foreground focus:outline-none focus:ring-1 focus:ring-ring"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-foreground mb-1">
                          Short Name
                        </label>
                        <input
                          type="text"
                          value={detailsForm.short_name}
                          onChange={e => setDetailsForm({ ...detailsForm, short_name: e.target.value })}
                          className="w-full px-3 py-2 text-sm rounded-md border border-input bg-background text-foreground focus:outline-none focus:ring-1 focus:ring-ring"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-foreground mb-1">
                          Headline Split Name 2
                        </label>
                        <input
                          type="text"
                          value={detailsForm.name_split_2}
                          onChange={e => setDetailsForm({ ...detailsForm, name_split_2: e.target.value })}
                          placeholder="e.g. at The Urban Cowboy"
                          className="w-full px-3 py-2 text-sm rounded-md border border-input bg-background text-foreground focus:outline-none focus:ring-1 focus:ring-ring"
                        />
                      </div>
                      <div className="md:col-span-2">
                        <label className="block text-xs font-semibold text-foreground mb-1">
                          URL Slug
                        </label>
                        <input
                          type="text"
                          value={detailsForm.slug}
                          onChange={e => setDetailsForm({ ...detailsForm, slug: e.target.value })}
                          className="w-full px-3 py-2 text-sm rounded-md border border-input bg-background text-foreground focus:outline-none focus:ring-1 focus:ring-ring"
                        />
                      </div>
                    </div>

                    {/* Descriptions */}
                    <div className="space-y-4">
                      <div>
                        <label className="block text-xs font-semibold text-foreground mb-1">
                          Benefit Statement (Headline)
                        </label>
                        <input
                          type="text"
                          value={detailsForm.benefit_statement}
                          onChange={e => setDetailsForm({ ...detailsForm, benefit_statement: e.target.value })}
                          placeholder="e.g. Clawfoot tub overlooking the Catskill mountains"
                          className="w-full px-3 py-2 text-sm rounded-md border border-input bg-background text-foreground focus:outline-none focus:ring-1 focus:ring-ring"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-foreground mb-1">
                          Short Description
                        </label>
                        <textarea
                          rows={2}
                          value={detailsForm.short_description}
                          onChange={e => setDetailsForm({ ...detailsForm, short_description: e.target.value })}
                          className="w-full px-3 py-2 text-sm rounded-md border border-input bg-background text-foreground focus:outline-none focus:ring-1 focus:ring-ring"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-foreground mb-1">
                          Long Description
                        </label>
                        <textarea
                          rows={4}
                          value={detailsForm.long_description}
                          onChange={e => setDetailsForm({ ...detailsForm, long_description: e.target.value })}
                          className="w-full px-3 py-2 text-sm rounded-md border border-input bg-background text-foreground focus:outline-none focus:ring-1 focus:ring-ring"
                        />
                      </div>
                    </div>

                      </CardContent>
                    </Card>
                    <Card className="rounded-none shadow-none">
                      <CardHeader className="p-[18px] pb-0"><h3 className="font-heading text-lg">Room specifications</h3></CardHeader>
                      <CardContent className="space-y-4 p-[18px]">
                    {/* Relationships & Configurations */}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-border">
                      <div>
                        <label className="block text-xs font-semibold text-foreground mb-1">
                          Building (D07 Resolved)
                        </label>
                        <HumanSelect
                          options={buildingOptions}
                          value={detailsForm.building_id}
                          onChange={e => setDetailsForm({ ...detailsForm, building_id: e.target.value })}
                          placeholder="Select building..."
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-foreground mb-1">
                          Room Type Group (D07 Resolved)
                        </label>
                        <HumanSelect
                          options={groupOptions}
                          value={detailsForm.group_id}
                          onChange={e => setDetailsForm({ ...detailsForm, group_id: e.target.value })}
                          placeholder="Select group..."
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-foreground mb-1">
                          Room Class (D07 Resolved)
                        </label>
                        <HumanSelect
                          options={roomClassOptions}
                          value={detailsForm.room_class_id}
                          onChange={e => setDetailsForm({ ...detailsForm, room_class_id: e.target.value })}
                          placeholder="Select room class..."
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-foreground mb-1">
                          Primary Bed Type (D07 Resolved)
                        </label>
                        <HumanSelect
                          options={bedTypeOptions}
                          value={detailsForm.bed_type_id}
                          onChange={e => setDetailsForm({ ...detailsForm, bed_type_id: e.target.value })}
                          placeholder="Select bed type..."
                        />
                      </div>
                    </div>

                    {/* Physical Metrics */}
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-2 border-t border-border">
                      <div>
                        <label className="block text-xs font-semibold text-foreground mb-1">
                          Square Feet
                        </label>
                        <input
                          type="number"
                          min={0}
                          value={detailsForm.square_feet}
                          onChange={e => setDetailsForm({ ...detailsForm, square_feet: Number(e.target.value) })}
                          className="w-full px-3 py-1.5 text-sm rounded-md border border-input bg-background text-foreground"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-foreground mb-1">
                          Number of Beds
                        </label>
                        <input
                          type="number"
                          min={0}
                          value={detailsForm.number_of_beds}
                          onChange={e => setDetailsForm({ ...detailsForm, number_of_beds: Number(e.target.value) })}
                          className="w-full px-3 py-1.5 text-sm rounded-md border border-input bg-background text-foreground"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-foreground mb-1">
                          Number of Bedrooms
                        </label>
                        <input
                          type="number"
                          min={0}
                          value={detailsForm.number_of_bedrooms}
                          onChange={e => setDetailsForm({ ...detailsForm, number_of_bedrooms: Number(e.target.value) })}
                          className="w-full px-3 py-1.5 text-sm rounded-md border border-input bg-background text-foreground"
                        />
                      </div>
                    </div>

                      </CardContent>
                    </Card>
                    <div className="flex justify-end pt-4 border-t border-border">
                      <Button type="submit" disabled={saving || !canEdit}>
                        {saving ? "Saving..." : "Save Details"}
                      </Button>
                    </div>
                  </form>

                  {/* Physical Units & Space Hierarchy Section */}
                  <Card className="rounded-none shadow-none p-[18px] space-y-6">
                    <div>
                      <h3 className="text-sm font-semibold tracking-tight text-foreground flex items-center gap-2">
                        <Building className="h-4 w-4 text-primary" />
                        Physical Units ({roomDetail?.physicalRooms?.length || 0})
                      </h3>
                      <p className="text-xs text-muted-foreground mt-0.5">
                        Specific guestroom unit inventory associated with this category.
                      </p>

                      <div className="mt-3 flex flex-wrap gap-2">
                        {roomDetail?.physicalRooms?.map((u: any) => (
                          <div
                            key={u.id}
                            className="flex items-center gap-2 px-3 py-1.5 rounded-lg border border-border bg-muted/30 text-xs font-medium"
                          >
                            <span>Unit {u.name || u.unit_number}</span>
                            <span className="text-[10px] text-muted-foreground uppercase">{u.inventory_kind || "physical-room"}</span>
                            <button
                              type="button"
                              onClick={() => handleDeletePhysicalUnit(u.id)}
                              className="text-muted-foreground hover:text-destructive"
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        ))}
                      </div>

                      {/* Add Unit Form */}
                      <div className="mt-3 flex flex-wrap items-center gap-2 max-w-md">
                        <input
                          type="text"
                          placeholder="Unit name / #"
                          value={newUnitNumber}
                          onChange={e => setNewUnitNumber(e.target.value)}
                          className="px-2.5 py-1 text-xs rounded border border-input bg-background text-foreground w-36"
                        />
                        <select
                          value={newUnitInventoryKind}
                          onChange={e => setNewUnitInventoryKind(e.target.value as any)}
                          className="px-2.5 py-1 text-xs rounded border border-input bg-background text-foreground"
                        >
                          <option value="physical-room">physical-room</option>
                          <option value="component-room">component-room</option>
                        </select>
                        <Button size="sm" variant="outline" type="button" onClick={handleAddPhysicalUnit} disabled={!canEdit}>
                          <Plus className="h-3.5 w-3.5 mr-1" /> Add Unit
                        </Button>
                      </div>
                    </div>

                    {/* Room Components / Space Hierarchy */}
                    <div>
                      <h3 className="text-sm font-semibold tracking-tight text-foreground flex items-center gap-2">
                        <Layers className="h-4 w-4 text-primary" />
                        Room Components & Spaces ({roomDetail?.components?.length || 0})
                      </h3>
                      <p className="text-xs text-muted-foreground mt-0.5">
                        Physical units linked as components under a component-room parent.
                      </p>

                      <div className="mt-3 space-y-2">
                        {roomDetail?.components?.map((c: any) => (
                          <div
                            key={`${c.parent_room_id || c.room_id}-${c.component_room_id}`}
                            className="flex items-center justify-between p-2.5 rounded-lg border border-border bg-muted/20 text-xs"
                          >
                            <div>
                              <span className="font-semibold text-foreground">{c.room_name || c.parent_room_id}</span>
                              <span className="text-muted-foreground mx-1">→</span>
                              <span className="text-foreground">{c.component_room_name || c.component_room_id}</span>
                            </div>
                            <button
                              type="button"
                              onClick={() => handleDeleteComponent(c.parent_room_id || c.room_id, c.component_room_id)}
                              className="text-muted-foreground hover:text-destructive"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        ))}
                      </div>

                      {/* Add Component Form */}
                      <div className="mt-3 flex flex-wrap items-center gap-2 max-w-xl">
                        <select
                          value={newCompParentUnitId}
                          onChange={e => setNewCompParentUnitId(e.target.value)}
                          className="px-2.5 py-1 text-xs rounded border border-input bg-background text-foreground"
                        >
                          <option value="">Select parent unit (component-room)...</option>
                          {roomDetail?.physicalRooms
                            ?.filter((u: any) => u.inventory_kind === "component-room")
                            .map((u: any) => (
                              <option key={u.id} value={u.id}>
                                {u.name} ({u.id})
                              </option>
                            ))}
                        </select>
                        <select
                          value={newCompChildUnitId}
                          onChange={e => setNewCompChildUnitId(e.target.value)}
                          className="px-2.5 py-1 text-xs rounded border border-input bg-background text-foreground"
                        >
                          <option value="">Select child unit (property-wide)...</option>
                          {((roomDetail?.propertyRooms?.length
                            ? roomDetail.propertyRooms
                            : (lookups?.physicalRooms?.length
                              ? lookups.physicalRooms
                              : (roomDetail?.physicalRooms || []))) as any[])
                            ?.filter((u: any) => u.id !== newCompParentUnitId)
                            .map((u: any) => (
                              <option key={u.id} value={u.id}>
                                {u.name} ({u.id}){u.room_type_name ? ` — ${u.room_type_name}` : ""}
                              </option>
                            ))}
                        </select>
                        <Button size="sm" variant="outline" type="button" onClick={handleAddComponent} disabled={!canEdit}>
                          <Plus className="h-3.5 w-3.5 mr-1" /> Add Component
                        </Button>
                      </div>
                    </div>
                  </Card>
                </TabsContent>

                {/* 2. PHOTOS TAB */}
                <TabsContent value="photos" className="space-y-4 pt-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <h3 className="text-sm font-semibold tracking-tight text-foreground">
                        Gallery Photo Placements
                      </h3>
                      <p className="text-xs text-muted-foreground">
                        Organize photos, adjust captions and alt text, and toggle guest exclusion.
                      </p>
                    </div>
                    <Button onClick={handleSavePhotos} disabled={saving || !canEdit} size="sm">
                      {saving ? "Saving..." : "Save Gallery Order"}
                    </Button>
                  </div>

                  {/* Add Placement Quick Form & Media Asset Picker */}
                  <div className="flex flex-wrap items-center gap-3 p-3 rounded-lg border border-border bg-muted/20">
                    <MediaAssetPicker
                      api={api}
                      locationId={selectedRoom?.location_id || currentProperty?.id}
                      kind="image"
                      title="Select Photo from Media Library"
                      showPlacementOverrides={false}
                      disabled={!canEdit}
                      onSelect={(asset, overrides) => {
                        setPhotosList(prev => [
                          ...prev,
                          {
                            placementId: `temp-${Date.now()}`,
                            mediaAssetId: asset.id || asset.mediaId,
                            displayOrder: prev.length + 1,
                            excluded: false,
                            caption: overrides?.captionOverride || asset.caption || "",
                            altText: overrides?.altTextOverride || asset.altText || "",
                            filename: asset.filename || asset.originalFilename || asset.id,
                            sourceUrl: asset.sourceUrl || null,
                          },
                        ]);
                        setFeedback({ tone: "success", message: `Added photo from Media Library (${asset.originalFilename || asset.filename || asset.id}).` });
                      }}
                      trigger={
                        <Button size="sm" variant="secondary" type="button" disabled={!canEdit}>
                          <Image className="h-3.5 w-3.5 mr-1" /> Select from Media Library
                        </Button>
                      }
                    />
                    <div className="flex items-center gap-2">
                      <span className="text-xs text-muted-foreground">or enter ID:</span>
                      <input
                        type="text"
                        placeholder="Media Asset ID..."
                        value={newPhotoAssetId}
                        onChange={e => setNewPhotoAssetId(e.target.value)}
                        className="px-3 py-1.5 text-xs rounded border border-input bg-background text-foreground w-48"
                      />
                      <Button size="sm" variant="outline" type="button" onClick={handleAddPhotoPlacement} disabled={!canEdit}>
                        <Plus className="h-3.5 w-3.5 mr-1" /> Add ID
                      </Button>
                    </div>
                  </div>

                  {/* Photos List */}
                  <div className="space-y-3">
                    {photosList.length === 0 ? (
                      <div className="py-12 text-center text-sm text-muted-foreground border border-dashed rounded-lg">
                        No gallery photos placed yet.
                      </div>
                    ) : (
                      photosList.map((photo, idx) => (
                        <div
                          key={photo.placementId || idx}
                          className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 p-3 rounded-lg border border-border bg-card"
                        >
                          <div className="flex items-center gap-3">
                            <span className="text-xs font-mono font-bold text-muted-foreground w-5 text-center">
                              {idx + 1}
                            </span>
                            <div className="h-14 w-20 rounded bg-muted/60 border border-border overflow-hidden flex items-center justify-center shrink-0">
                              {photo.sourceUrl ? (
                                <img
                                  src={photo.sourceUrl}
                                  alt={photo.altText || photo.filename}
                                  className="h-full w-full object-cover"
                                />
                              ) : (
                                <Image className="h-5 w-5 text-muted-foreground" />
                              )}
                            </div>
                            <div>
                              <p className="text-xs font-semibold text-foreground truncate max-w-xs">
                                {photo.filename || photo.mediaAssetId}
                              </p>
                              <div className="flex items-center gap-2 mt-1">
                                <label className="flex items-center gap-1.5 text-[11px] text-muted-foreground cursor-pointer">
                                  <input
                                    type="checkbox"
                                    checked={!!photo.excluded}
                                    onChange={e => {
                                      const checked = e.target.checked;
                                      setPhotosList(prev =>
                                        prev.map((p, i) => (i === idx ? { ...p, excluded: checked } : p)),
                                      );
                                    }}
                                  />
                                  <span>Exclude from Guest Gallery</span>
                                </label>
                              </div>
                            </div>
                          </div>

                          <div className="flex flex-col sm:flex-row items-end sm:items-center gap-2 w-full sm:w-auto">
                            <div className="flex flex-col gap-1 w-full sm:w-auto">
                              <input
                                type="text"
                                placeholder="Alt text"
                                value={photo.altText || ""}
                                onChange={e => {
                                  const val = e.target.value;
                                  setPhotosList(prev =>
                                    prev.map((p, i) => (i === idx ? { ...p, altText: val } : p)),
                                  );
                                }}
                                className="px-2 py-1 text-xs rounded border border-input bg-background text-foreground w-36"
                              />
                              <input
                                type="text"
                                placeholder="Caption override"
                                value={photo.caption || ""}
                                onChange={e => {
                                  const val = e.target.value;
                                  setPhotosList(prev =>
                                    prev.map((p, i) => (i === idx ? { ...p, caption: val } : p)),
                                  );
                                }}
                                className="px-2 py-1 text-xs rounded border border-input bg-background text-foreground w-36"
                              />
                            </div>
                            <div className="flex items-center gap-1">
                              <Button
                                size="icon"
                                variant="outline"
                                type="button"
                                disabled={idx === 0}
                                onClick={() => handleMovePhoto(idx, "up")}
                                aria-label="Move photo up"
                              >
                                ↑
                              </Button>
                              <Button
                                size="icon"
                                variant="outline"
                                type="button"
                                disabled={idx === photosList.length - 1}
                                onClick={() => handleMovePhoto(idx, "down")}
                                aria-label="Move photo down"
                              >
                                ↓
                              </Button>
                              <Button
                                size="icon"
                                variant="ghost"
                                type="button"
                                onClick={() => handleRemovePhotoPlacement(idx)}
                              >
                                <Trash2 className="h-4 w-4 text-destructive" />
                              </Button>
                            </div>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </TabsContent>

                {/* 3. AMENITIES TAB */}
                <TabsContent value="amenities" className="space-y-4 pt-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <h3 className="text-sm font-semibold tracking-tight text-foreground">
                        Assigned Room Amenities
                      </h3>
                      <p className="text-xs text-muted-foreground">
                        Assign canonical amenities and customize display order.
                      </p>
                    </div>
                    <Button onClick={handleSaveAmenities} disabled={saving || !canEdit} size="sm">
                      {saving ? "Saving..." : "Save Amenities"}
                    </Button>
                  </div>

                  {/* Add Amenity Form */}
                  <div className="flex items-center gap-2 p-3 rounded-lg border border-border bg-muted/20">
                    <select
                      value={selectedAmenityIdToAdd}
                      onChange={e => setSelectedAmenityIdToAdd(e.target.value)}
                      className="px-3 py-1.5 text-xs rounded border border-input bg-background text-foreground max-w-xs"
                    >
                      <option value="">Select an amenity to assign...</option>
                      {lookups?.amenities.map(a => (
                        <option key={a.id} value={a.id}>
                          {a.name} ({a.category})
                        </option>
                      ))}
                    </select>
                    <Button size="sm" variant="secondary" type="button" onClick={handleAddAmenity} disabled={!canEdit}>
                      <Plus className="h-3.5 w-3.5 mr-1" /> Add Amenity
                    </Button>
                  </div>

                  {/* Amenities List */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {amenitiesList.length === 0 ? (
                      <div className="col-span-2 py-12 text-center text-sm text-muted-foreground border border-dashed rounded-lg">
                        No amenities assigned to this room yet.
                      </div>
                    ) : (
                      amenitiesList.map((amenity, idx) => (
                        <div
                          key={amenity.amenityId || idx}
                          className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 p-3 rounded-lg border border-border bg-card text-xs"
                        >
                          <div>
                            <div className="flex items-center gap-2">
                              <span className={`font-semibold ${amenity.excluded ? "line-through text-muted-foreground" : "text-foreground"}`}>
                                {amenity.name}
                              </span>
                              <span className="text-muted-foreground capitalize">({amenity.category})</span>
                              {amenity.autoIncluded && (
                                <span className="text-[10px] font-semibold text-primary uppercase">Auto-included</span>
                              )}
                              {amenity.excluded && (
                                <span className="text-[10px] font-semibold text-destructive uppercase bg-destructive/10 px-1.5 py-0.5 rounded">
                                  Excluded
                                </span>
                              )}
                            </div>
                            <div className="mt-1">
                              <label className="inline-flex items-center gap-1.5 text-[11px] text-muted-foreground cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={!!amenity.excluded}
                                  onChange={() => handleToggleAmenityExcluded(idx)}
                                  disabled={!canEdit}
                                  className="rounded border-input text-primary focus:ring-primary h-3.5 w-3.5"
                                />
                                <span>Exclude from room</span>
                              </label>
                            </div>
                          </div>
                          <div className="flex items-center gap-1">
                            <Button
                              size="icon"
                              variant="outline"
                              type="button"
                              disabled={idx === 0 || !canEdit}
                              onClick={() => handleMoveAmenity(idx, "up")}
                              aria-label="Move amenity up"
                            >
                              ↑
                            </Button>
                            <Button
                              size="icon"
                              variant="outline"
                              type="button"
                              disabled={idx === amenitiesList.length - 1 || !canEdit}
                              onClick={() => handleMoveAmenity(idx, "down")}
                              aria-label="Move amenity down"
                            >
                              ↓
                            </Button>
                            <Button
                              size="icon"
                              variant="ghost"
                              type="button"
                              disabled={!canEdit}
                              onClick={() => handleRemoveAmenity(idx)}
                              aria-label="Remove amenity"
                            >
                              <Trash2 className="h-4 w-4 text-destructive" />
                            </Button>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </TabsContent>

                {/* 4. POLICIES TAB */}
                <TabsContent value="policies" className="space-y-4 pt-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <h3 className="text-sm font-semibold tracking-tight text-foreground">
                        Room Policies & House Rules
                      </h3>
                      <p className="text-xs text-muted-foreground">
                        Standard property policies and specific room conditions.
                      </p>
                    </div>
                    <Button onClick={handleSavePolicies} disabled={saving || !canEdit} size="sm">
                      {saving ? "Saving..." : "Save Policies"}
                    </Button>
                  </div>

                  {/* Add Policy Form */}
                  <div className="flex items-center gap-2 p-3 rounded-lg border border-border bg-muted/20">
                    <select
                      value={selectedPolicyIdToAdd}
                      onChange={e => setSelectedPolicyIdToAdd(e.target.value)}
                      className="px-3 py-1.5 text-xs rounded border border-input bg-background text-foreground max-w-xs"
                    >
                      <option value="">Select a policy to assign...</option>
                      {lookups?.policies.map(p => (
                        <option key={p.id} value={p.id}>
                          {p.name} ({p.policy_type || p.type_id})
                        </option>
                      ))}
                    </select>
                    <Button size="sm" variant="secondary" type="button" onClick={handleAddPolicy} disabled={!canEdit}>
                      <Plus className="h-3.5 w-3.5 mr-1" /> Add Policy
                    </Button>
                  </div>

                  {/* Policies List */}
                  <div className="space-y-2">
                    {policiesList.length === 0 ? (
                      <div className="py-12 text-center text-sm text-muted-foreground border border-dashed rounded-lg">
                        No policies assigned to this room yet.
                      </div>
                    ) : (
                      policiesList.map((pol, idx) => (
                        <div
                          key={pol.policyId || idx}
                          className="flex items-center justify-between p-3 rounded-lg border border-border bg-card text-xs"
                        >
                          <div>
                            <span className="font-semibold text-foreground">{pol.name}</span>
                            {(pol.policyType || pol.type_id) && (
                              <span className="text-muted-foreground ml-2 capitalize">({pol.policyType || pol.type_id})</span>
                            )}
                            {(pol.description || pol.short_description) && (
                              <p className="text-[11px] text-muted-foreground mt-0.5">{pol.description || pol.short_description}</p>
                            )}
                          </div>
                          <div className="flex items-center gap-1">
                            <Button
                              size="icon"
                              variant="outline"
                              type="button"
                              disabled={idx === 0 || !canEdit}
                              onClick={() => handleMovePolicy(idx, "up")}
                              aria-label="Move policy up"
                            >
                              ↑
                            </Button>
                            <Button
                              size="icon"
                              variant="outline"
                              type="button"
                              disabled={idx === policiesList.length - 1 || !canEdit}
                              onClick={() => handleMovePolicy(idx, "down")}
                              aria-label="Move policy down"
                            >
                              ↓
                            </Button>
                            <Button
                              size="icon"
                              variant="ghost"
                              type="button"
                              disabled={!canEdit}
                              onClick={() => handleRemovePolicy(idx)}
                              aria-label="Remove policy"
                            >
                              <Trash2 className="h-4 w-4 text-destructive" />
                            </Button>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </TabsContent>

                {/* 5. REVIEWS TAB */}
                <TabsContent value="reviews" className="space-y-4 pt-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <h3 className="text-sm font-semibold tracking-tight text-foreground">
                        Guest Reviews & Social Proof
                      </h3>
                      <p className="text-xs text-muted-foreground">
                        Attributed reviews with verified review source associations.
                      </p>
                    </div>
                    <Button onClick={handleOpenAddReview} disabled={!canEdit} size="sm">
                      <Plus className="h-3.5 w-3.5 mr-1" /> Add Review
                    </Button>
                  </div>

                  {/* Reviews List */}
                  <div className="space-y-3">
                    {reviewsList.length === 0 ? (
                      <div className="py-12 text-center text-sm text-muted-foreground border border-dashed rounded-lg">
                        No reviews added for this room.
                      </div>
                    ) : (
                      reviewsList.map(rev => (
                        <div
                          key={rev.id}
                          className="p-4 rounded-lg border border-border bg-card space-y-2 text-xs"
                        >
                          <div className="flex items-center justify-between">
                            <div className="flex items-center gap-2">
                              <span className="font-semibold text-foreground">{rev.reviewerName}</span>
                              <span className="text-muted-foreground">•</span>
                              <span className="text-muted-foreground">{rev.reviewSourceName}</span>
                              <span className="text-muted-foreground">•</span>
                              <span className="text-muted-foreground">{rev.reviewDate ? rev.reviewDate.slice(0, 10) : ""}</span>
                            </div>
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => handleOpenEditReview(rev)}
                                className="text-primary hover:underline ml-2"
                              >
                                Edit
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteReview(rev.id)}
                                className="text-destructive hover:underline ml-1"
                              >
                                Delete
                              </button>
                            </div>
                          </div>
                          <p className="italic text-foreground/90">"{rev.quote}"</p>
                        </div>
                      ))
                    )}
                  </div>

                  {/* Review Add/Edit Modal/Card */}
                  {reviewDialogMode && (
                    <div className="p-4 rounded-lg border border-primary/40 bg-accent/20 space-y-4">
                      <h4 className="text-xs font-semibold uppercase tracking-wider text-primary">
                        {reviewDialogMode === "add" ? "New Guest Review" : "Edit Guest Review"}
                      </h4>
                      <form onSubmit={handleSaveReview} className="space-y-3">
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <div>
                            <label className="block text-[11px] font-medium text-foreground mb-1">
                              Reviewer Name *
                            </label>
                            <input
                              type="text"
                              required
                              value={reviewForm.reviewerName}
                              onChange={e => setReviewForm({ ...reviewForm, reviewerName: e.target.value })}
                              className="w-full px-2.5 py-1 text-xs rounded border border-input bg-background"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] font-medium text-foreground mb-1">
                              Review Source (D07 Resolved)
                            </label>
                            <select
                              value={reviewForm.reviewSourceId}
                              onChange={e => setReviewForm({ ...reviewForm, reviewSourceId: e.target.value })}
                              className="w-full px-2.5 py-1 text-xs rounded border border-input bg-background"
                            >
                              <option value="">Select source...</option>
                              {lookups?.reviewSources.map(s => (
                                <option key={s.id} value={s.id}>
                                  {s.name}
                                </option>
                              ))}
                            </select>
                          </div>
                        </div>

                        <div>
                          <label className="block text-[11px] font-medium text-foreground mb-1">
                            Quote / Excerpt *
                          </label>
                          <textarea
                            rows={2}
                            required
                            value={reviewForm.quote}
                            onChange={e => setReviewForm({ ...reviewForm, quote: e.target.value })}
                            className="w-full px-2.5 py-1 text-xs rounded border border-input bg-background"
                          />
                        </div>

                        <div className="flex justify-end gap-2">
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => setReviewDialogMode(null)}
                          >
                            Cancel
                          </Button>
                          <Button type="submit" size="sm" disabled={saving}>
                            {saving ? "Saving..." : "Save Review"}
                          </Button>
                        </div>
                      </form>
                    </div>
                  )}
                </TabsContent>

                {/* 6. MATCHING TAB */}
                <TabsContent value="matching" className="space-y-6 pt-4">
                  <form onSubmit={handleSaveMatching} className="space-y-6">
                    <div className="flex items-center justify-between">
                      <div>
                        <h3 className="text-sm font-semibold tracking-tight text-foreground">
                          Room Matching Profile & Suitability
                        </h3>
                        <p className="text-xs text-muted-foreground">
                          Party type scoring, feature highlights, and interest affinities for the match engine.
                        </p>
                      </div>
                      <Button type="submit" disabled={saving || !canEdit} size="sm">
                        {saving ? "Saving..." : "Save Matching Profile"}
                      </Button>
                    </div>

                    {/* Tagline & Policies */}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div className="md:col-span-2">
                        <label className="block text-xs font-semibold text-foreground mb-1">
                          Match Tagline
                        </label>
                        <input
                          type="text"
                          value={matchingProfile.tagline}
                          onChange={e => setMatchingProfile({ ...matchingProfile, tagline: e.target.value })}
                          placeholder="e.g. Perfect for a secluded romantic escape"
                          className="w-full px-3 py-1.5 text-xs rounded-md border border-input bg-background"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-foreground mb-1">
                          Dog Policy
                        </label>
                        <select
                          value={matchingProfile.dogPolicy}
                          onChange={e => setMatchingProfile({ ...matchingProfile, dogPolicy: e.target.value })}
                          className="w-full px-3 py-1.5 text-xs rounded-md border border-input bg-background"
                        >
                          <option value="allowed">Allowed</option>
                          <option value="notAllowed">Not Allowed</option>
                          <option value="unknown">Unknown</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-foreground mb-1">
                          Age Policy
                        </label>
                        <select
                          value={matchingProfile.agePolicy}
                          onChange={e => setMatchingProfile({ ...matchingProfile, agePolicy: e.target.value })}
                          className="w-full px-3 py-1.5 text-xs rounded-md border border-input bg-background"
                        >
                          <option value="adultsOnly21">Adults Only (21+)</option>
                          <option value="adult21Required">Adult (21+) Required</option>
                          <option value="none">None</option>
                        </select>
                      </div>
                    </div>

                    {/* Party Scores (0-5) */}
                    <div className="p-4 rounded-lg border border-border bg-card space-y-3">
                      <h4 className="text-xs font-semibold text-foreground uppercase tracking-wider">
                        Party Type Suitability Scores (0 - 5)
                      </h4>
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 text-xs">
                        <div>
                          <label className="block font-medium mb-1">Partner / Couple</label>
                          <input
                            type="number"
                            min={0}
                            max={5}
                            value={partyScores.partner}
                            onChange={e => setPartyScores({ ...partyScores, partner: Number(e.target.value) })}
                            className="w-full px-2.5 py-1 rounded border border-input bg-background"
                          />
                        </div>
                        <div>
                          <label className="block font-medium mb-1">Friends / Group</label>
                          <input
                            type="number"
                            min={0}
                            max={5}
                            value={partyScores.friends}
                            onChange={e => setPartyScores({ ...partyScores, friends: Number(e.target.value) })}
                            className="w-full px-2.5 py-1 rounded border border-input bg-background"
                          />
                        </div>
                        <div>
                          <label className="block font-medium mb-1">Family</label>
                          <input
                            type="number"
                            min={0}
                            max={5}
                            value={partyScores.family}
                            onChange={e => setPartyScores({ ...partyScores, family: Number(e.target.value) })}
                            className="w-full px-2.5 py-1 rounded border border-input bg-background"
                          />
                        </div>
                        <div>
                          <label className="block font-medium mb-1">Solo Traveler</label>
                          <input
                            type="number"
                            min={0}
                            max={5}
                            value={partyScores.solo}
                            onChange={e => setPartyScores({ ...partyScores, solo: Number(e.target.value) })}
                            className="w-full px-2.5 py-1 rounded border border-input bg-background"
                          />
                        </div>
                      </div>
                    </div>

                    {/* 10 Verified Feature Toggles */}
                    <div className="p-4 rounded-lg border border-border bg-card space-y-3">
                      <h4 className="text-xs font-semibold text-foreground uppercase tracking-wider">
                        10 Verified Feature Attributes
                      </h4>
                      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3 text-xs">
                        {([
                          ["indoorTub", "Indoor Soaking Tub"],
                          ["outdoorSoak", "Outdoor Soaking Tub / Shower"],
                          ["privateDeck", "Private Deck / Porch"],
                          ["scenicView", "Scenic Mountain / Nature View"],
                          ["ownPlace", "Entire Cabin / Own Place"],
                          ["simpleCozy", "Simple & Cozy Room"],
                          ["heatedFloors", "Radiant Heated Floors"],
                          ["fireplace", "Working Fireplace / Stove"],
                          ["fullKitchen", "Full Kitchen / Kitchenette"],
                          ["separateLivingRoom", "Separate Living Room"],
                        ] as const).map(([key, label]) => (
                          <label
                            key={key}
                            className="flex items-center gap-2 p-2 rounded border border-border/60 bg-muted/20 cursor-pointer hover:bg-muted/40"
                          >
                            <input
                              type="checkbox"
                              checked={!!featuresState[key]}
                              onChange={e =>
                                setFeaturesState({ ...featuresState, [key]: e.target.checked })
                              }
                            />
                            <span className="font-medium text-foreground">{label}</span>
                          </label>
                        ))}
                      </div>
                    </div>

                    {/* Interest Scores */}
                    <div className="p-4 rounded-lg border border-border bg-card space-y-3">
                      <h4 className="text-xs font-semibold text-foreground uppercase tracking-wider">
                        Interest Affinity Scores (0 - 5)
                      </h4>
                      <div className="space-y-3">
                        {interestScoresState.map((item, idx) => (
                          <div
                            key={item.interestId || idx}
                            className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-center text-xs p-2 rounded border border-border/50"
                          >
                            <span className="sm:col-span-3 font-semibold text-foreground">
                              {item.name}
                            </span>
                            <div className="sm:col-span-2">
                              <input
                                type="number"
                                min={0}
                                max={5}
                                value={item.score}
                                onChange={e => {
                                  const val = Number(e.target.value);
                                  setInterestScoresState(prev =>
                                    prev.map((it, i) => (i === idx ? { ...it, score: val } : it)),
                                  );
                                }}
                                className="w-full px-2 py-1 rounded border border-input bg-background"
                              />
                            </div>
                            <div className="sm:col-span-7">
                              <input
                                type="text"
                                placeholder="Scoring basis or reason..."
                                value={item.reason || ""}
                                onChange={e => {
                                  const val = e.target.value;
                                  setInterestScoresState(prev =>
                                    prev.map((it, i) => (i === idx ? { ...it, reason: val } : it)),
                                  );
                                }}
                                className="w-full px-2 py-1 rounded border border-input bg-background"
                              />
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  </form>
                </TabsContent>
                </div>
                <aside className={activeTab === "details" ? "min-w-0 space-y-4" : "grid min-w-0 gap-4 md:grid-cols-3"} aria-label="Room context">
                  <Card className="rounded-none shadow-none">
                    <CardHeader className="p-[18px] pb-0"><h3 className="font-heading text-lg">Property &amp; building</h3></CardHeader>
                    <CardContent className="space-y-3 p-[18px] text-sm">
                      <dl className="space-y-2">
                        <div className="flex flex-wrap justify-between gap-2"><dt className="text-muted-foreground">Property</dt><dd>{lookups?.properties.find(p => p.id === selectedRoom?.location_id)?.name ?? (currentProperty?.isPortfolio ? "—" : currentProperty?.shortName) ?? "—"}</dd></div>
                        <div className="flex flex-wrap justify-between gap-2"><dt className="text-muted-foreground">Building</dt><dd>{selectedRoom?.building_name || "—"}</dd></div>
                        <div className="flex flex-wrap justify-between gap-2"><dt className="text-muted-foreground">Group</dt><dd>{selectedRoom?.group_name || "—"}</dd></div>
                      </dl>
              {/* Immutable Mews Category Badge & D07 Banner */}
              <div className="space-y-3 text-xs">
                <div className="flex flex-wrap items-center gap-2 text-foreground font-medium">
                  <Lock className="h-3.5 w-3.5 text-muted-foreground" />
                  <span>Mews Source Identity (Immutable):</span>
                  <code className="max-w-full break-all px-1.5 py-0.5 bg-background border border-border text-primary font-mono text-[11px]">
                    {roomDetail?.room?.mews_room_category_id || "None"}
                  </code>
                </div>
                <div className="flex flex-wrap items-center gap-2 text-muted-foreground">
                  <span>Synced: {roomDetail?.sourceMetadata?.source_last_synced_utc ? new Date(roomDetail.sourceMetadata.source_last_synced_utc).toLocaleDateString() : "Never"}</span>
                  <span>•</span>
                  <span>Status: {roomDetail?.room?.active ? "Active" : "Inactive"}</span>
                </div>
              </div>

                    </CardContent>
                  </Card>
                  <Card className="rounded-none shadow-none">
                    <CardHeader className="p-[18px] pb-0"><h3 className="font-heading text-lg">Publishing</h3></CardHeader>
                    <CardContent className="space-y-3 p-[18px] text-sm">
                      <p>Manage the guest-facing version of this room.</p>
                      <span className="inline-block border border-border bg-muted px-2 py-1 text-xs capitalize">{roomDetail?.publication?.state || selectedRoom?.publication_state || "Unknown"}</span>
                {/* Publication Controls */}
                <div className="flex flex-wrap items-center gap-2">
                  {roomDetail?.publication?.state !== "published" && (
                    <Button
                      size="sm"
                      onClick={() => handlePublishRoom("published")}
                      disabled={saving || !canEdit}
                    >
                      <Sparkles className="h-3.5 w-3.5 mr-1" />
                      Publish Guest Output
                    </Button>
                  )}
                  {roomDetail?.publication?.state === "published" && (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => handlePublishRoom("draft")}
                      disabled={saving || !canEdit}
                    >
                      Revert to Draft
                    </Button>
                  )}
                  {roomDetail?.publication?.state !== "archived" && (
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => handlePublishRoom("archived")}
                      disabled={saving || !canEdit}
                    >
                      Archive
                    </Button>
                  )}
                </div>
                    </CardContent>
                  </Card>
                  <Card className="rounded-none shadow-none">
                    <CardHeader className="p-[18px] pb-0"><h3 className="font-heading text-lg">Room photos</h3></CardHeader>
                    <CardContent className="space-y-3 p-[18px] text-sm">
                      <p>{photosList.length} gallery placements</p>
                      <Button variant="outline" onClick={() => setActiveTab("photos")}>Manage gallery</Button>
                    </CardContent>
                  </Card>
                </aside>
              </div>
              </Tabs>
            </>
          )}
      </div>
      )}
    </div>
  );
}
