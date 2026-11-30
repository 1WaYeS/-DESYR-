export type DeliveryAddress = {
  id?: number;
  name: string;
  phone: string;
  line: string;
  city: string;
  postal_code: string;
  country: string;
};

// All receipt values come from the saved order response, never the live cart.
export type CheckoutOrder = {
  id: string;
  requestId: string;
  status: string;
  paymentMethod: string;
  paymentStatus: string;
  email: string;
  address: DeliveryAddress;
  subtotal: string;
  shipping: string;
  total: string;
  createdAt: string;
  items: { name: string; size: string; colour: string; quantity: number; unit_price: string; image: string; brand_id: string }[];
  shipments: { brand_id: string; status: string; fee: string; note: string; tracking_url: string; tracking_number: string }[];
  return: { status: string; note: string } | null;
};

export type CheckoutStep = 'bag' | 'identity' | 'details' | 'review' | 'receipt';
