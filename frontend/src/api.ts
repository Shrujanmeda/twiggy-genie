import { Cart, GroupOrder, Order, OrderPreview, PreferenceMemory, Restaurant, User, Dish, GuardrailEvent } from './types';

const TOKEN_KEY = 'twiggy_token';

export function getToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

export function setToken(token: string | null) {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
}

async function req<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = getToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((init.headers as Record<string, string>) || {}),
  };
  if (token) headers.Authorization = `Bearer ${token}`;

  const res = await fetch(path, { ...init, headers });
  if (!res.ok) {
    let msg = `Request failed (${res.status})`;
    try {
      const body = await res.json();
      if (typeof body.detail === 'string') msg = body.detail;
      else if (body.detail?.message) msg = body.detail.message;
      else if (body.message) msg = body.message;
    } catch {
      /* ignore */
    }
    throw new Error(msg);
  }
  return res.json() as Promise<T>;
}

export const api = {
  signup: (data: {
    email: string;
    password: string;
    name: string;
    city: string;
    diet: string;
    allergens: string[];
    budget: number;
  }) => req<{ token: string; user: User }>('/api/auth/signup', { method: 'POST', body: JSON.stringify(data) }),

  login: (email: string, password: string) =>
    req<{ token: string; user: User }>('/api/auth/login', { method: 'POST', body: JSON.stringify({ email, password }) }),

  me: () => req<{ user: User }>('/api/auth/me'),

  updateProfile: (data: Partial<User>) =>
    req<User>('/api/profile', { method: 'PATCH', body: JSON.stringify(data) }),

  restaurants: (params: Record<string, string | number | boolean | undefined> = {}) => {
    const qs = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== '' && v !== null) qs.set(k, String(v));
    });
    return req<{ restaurants: Restaurant[]; count: number }>(`/api/restaurants?${qs.toString()}`);
  },

  menu: (restaurantId: string, safeOnly = false) =>
    req<{ restaurant: Restaurant; dishes: Dish[]; total_dishes: number; filtered_unsafe_count: number }>(
      `/api/restaurants/${restaurantId}/menu?safe_only=${safeOnly}`
    ),

  cart: () => req<Cart>('/api/cart'),

  addToCart: (dish_id: string, quantity = 1) =>
    req<Cart>('/api/cart/items', { method: 'POST', body: JSON.stringify({ dish_id, quantity }) }),

  updateCartItem: (dish_id: string, quantity: number) =>
    req<Cart>(`/api/cart/items/${dish_id}`, { method: 'PATCH', body: JSON.stringify({ quantity }) }),

  clearCart: () => req<Cart>('/api/cart', { method: 'DELETE' }),

  previewOrder: (delivery_address?: string, high_value_confirmed = false) =>
    req<OrderPreview>('/api/orders/preview', {
      method: 'POST',
      body: JSON.stringify({ delivery_address, high_value_confirmed }),
    }),

  placeOrder: (confirmation_id: string, high_value_confirmed = false) =>
    req<Order>('/api/orders/place', {
      method: 'POST',
      body: JSON.stringify({ confirmation_id, high_value_confirmed }),
    }),

  orders: () => req<{ orders: Order[] }>('/api/orders'),

  advanceOrder: (orderId: string) => req<Order>(`/api/orders/${orderId}/advance`, { method: 'POST' }),

  cancelOrder: (orderId: string) => req<Order>(`/api/orders/${orderId}/cancel`, { method: 'POST' }),

  memory: () => req<PreferenceMemory>('/api/memory'),

  securityEvents: () => req<{ events: GuardrailEvent[] }>('/api/security-events'),

  chatHistory: (sessionId = 'default') =>
    req<{ session_id: string; messages: { id: number; role: 'user' | 'assistant'; content: string; tool_calls: any[]; guardrail_events: any[] }[] }>(
      `/api/chat/history?session_id=${encodeURIComponent(sessionId)}`
    ),

  clearChatHistory: (sessionId = 'default') =>
    req<{ cleared: boolean }>(`/api/chat/history?session_id=${encodeURIComponent(sessionId)}`, { method: 'DELETE' }),

  createGroupOrder: (restaurant_id: string, title: string) =>
    req<GroupOrder>('/api/group-orders', { method: 'POST', body: JSON.stringify({ restaurant_id, title }) }),

  getGroupOrder: (groupId: string) => req<GroupOrder>(`/api/group-orders/${groupId}`),

  addGroupItem: (groupId: string, participant_name: string, dish_id: string, quantity = 1) =>
    req<GroupOrder>(`/api/group-orders/${groupId}/items`, {
      method: 'POST',
      body: JSON.stringify({ participant_name, dish_id, quantity }),
    }),

  importGroupOrder: (groupId: string) =>
    req<{ cart: Cart; blocked_items: { dish_id: string; participant: string; reason: string }[] }>(
      `/api/group-orders/${groupId}/import-to-cart`,
      { method: 'POST' }
    ),
};
