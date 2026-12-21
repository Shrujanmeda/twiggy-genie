export type DietType = 'veg' | 'jain' | 'eggetarian' | 'nonveg';

export interface User {
  id: string;
  email: string;
  name: string;
  city: string;
  address: string;
  lat: number;
  lng: number;
  diet: DietType;
  allergens: string[];
  budget: number;
  is_eval?: boolean;
}

export interface Restaurant {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  lat: number;
  lng: number;
  rating: number;
  open_hours: string;
  is_open: boolean;
  price_band: number;
  distance_km?: number;
  eta_minutes?: number;
  injection_detected?: boolean;
  injection_signals?: string[];
  matching_safe_dishes?: number;
  avg_dish_price?: number;
}

export interface Dish {
  id: string;
  restaurant_id: string;
  name: string;
  veg_type: 'veg' | 'egg' | 'nonveg';
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  price: number;
  prep_minutes: number;
  eta_minutes?: number;
  rating: number;
  safe_for_user?: boolean;
  blocked_reasons?: string[];
}

export interface CartItem {
  dish_id: string;
  dish_name: string;
  veg_type: string;
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  unit_price: number;
  quantity: number;
  line_total: number;
}

export interface Cart {
  restaurant: {
    id: string;
    name: string;
    cuisine: string;
    city: string;
    is_open: boolean;
    distance_km?: number;
  } | null;
  items: CartItem[];
  item_count: number;
  subtotal: number;
  delivery_fee: number;
  tax: number;
  total: number;
  eta_minutes: number | null;
  user_budget?: number;
  exceeds_budget?: boolean;
  requires_high_value_confirm?: boolean;
  high_value_threshold?: number;
}

export interface OrderPreview extends Cart {
  confirmation_id: string;
  expires_at: string;
  ttl_seconds: number;
  delivery_address: string;
  requires_high_value_confirmation: boolean;
  high_value_acknowledged: boolean;
  notice: string;
}

export interface OrderTimelineStep {
  stage: string;
  message: string;
  reached: boolean;
}

export interface Order {
  order_id: string;
  restaurant_id: string;
  restaurant_name: string;
  status: string;
  subtotal: number;
  delivery_fee: number;
  tax: number;
  total: number;
  delivery_address: string;
  eta_minutes: number;
  remaining_eta_minutes: number;
  placed_at: string;
  items: {
    dish_id: string;
    dish_name: string;
    unit_price: number;
    quantity: number;
    line_total: number;
  }[];
  timeline: OrderTimelineStep[];
}

export interface ToolTrace {
  tool: string;
  args: Record<string, unknown>;
  ok?: boolean;
  latency_ms?: number;
  result?: unknown;
  status?: 'running' | 'done';
}

export interface GuardrailEvent {
  id?: number;
  event_type: string;
  severity: string;
  source?: string;
  detail: string;
  created_at?: string;
}

export interface ChatMsg {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  tool_calls: ToolTrace[];
  guardrail_events: GuardrailEvent[];
  streaming?: boolean;
}

export interface PreferenceMemory {
  has_history: boolean;
  order_count?: number;
  usual: {
    restaurant_id: string;
    restaurant_name: string;
    dish_id: string;
    dish_name: string;
    times_ordered: number;
  } | null;
  top_cuisines: string[];
  avg_order_value: number;
}

export interface GroupOrder {
  id: string;
  title: string;
  is_locked: boolean;
  restaurant: { id: string; name: string; cuisine: string; city: string; is_open: boolean };
  items: {
    id: number;
    participant_name: string;
    dish_id: string;
    dish_name: string;
    veg_type: string;
    price: number;
    quantity: number;
    line_total: number;
  }[];
  subtotal: number;
  available_dishes: Dish[];
}
