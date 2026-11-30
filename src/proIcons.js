// src/proIcons.js
// Pictures for the console's Runner pages (owner, 30 Nov 2026: "add
// representations, like images and icons that match; right now it's just
// text"). One icon set (lucide-react), picked by what a thing is about, so
// the same topic always shows the same picture: runners a bike, stores a shop
// front, money a wallet, and so on.
import React from 'react';
import {
  TriangleAlert, OctagonAlert, Info, CircleCheckBig, ShoppingBag, Bike, Users, Store, Gift, Wallet, CreditCard, Globe,
  BellOff, ShieldCheck, UtensilsCrossed, Activity, Clock, Coins, ListChecks, Receipt, Truck, Timer, Smartphone, Server,
  Megaphone, BookOpen, TrendingUp, Banknote, UserPlus, Inbox, PackageCheck, CircleX, MapPin,
} from 'lucide-react';

export const LEVEL_ICON = { act: OctagonAlert, look: TriangleAlert, info: Info, good: CircleCheckBig, unknown: Info };

// What a control-room item is about, from its key and wording. First match wins.
const TOPICS = [
  [/tablet|notif|alert(s)? (are )?off|push/i, BellOff],
  [/admin/i, ShieldCheck],
  [/menu|dish|photo|price of 0/i, UtensilsCrossed],
  [/runner|dasher|online/i, Bike],
  [/store|canteen|kitchen|counter/i, Store],
  [/refund|card|fygaro|payment/i, CreditCard],
  [/cash|coin|wallet|float|owe/i, Wallet],
  [/billing|bill|budget|cost|google cloud/i, Banknote],
  [/domain|site|dns|certificate|web/i, Globe],
  [/function|server|deploy|error|scheduler|index/i, Server],
  [/whatsapp|bot|message/i, Smartphone],
  [/sign-?up|student|account/i, UserPlus],
  [/order|waiting|deliver/i, ShoppingBag],
  [/late|hour|time|slow/i, Timer],
];
export function topicIcon(i) {
  const text = `${i?.key || ''} ${i?.what || ''}`;
  const hit = TOPICS.find(([re]) => re.test(text));
  return hit ? hit[1] : LEVEL_ICON[i?.lv] || Info;
}

// The control room's sections and tabs
export const SECTION_ICON = { orders: ShoppingBag, money: Wallet, people: Users, running: Activity };
export const TAB_ICON = { now: Activity, finance: TrendingUp, signups: UserPlus, trading: Store, money: Wallet, people: Users, cash: Banknote, running: Server, handbook: BookOpen };

// The Orders page
export const ORDERS_ICON = {
  needs: TriangleAlert, open: ShoppingBag, mine: Bike, online: Users, stores: Store, offer: Gift,
  views: { orders: Inbox, stores: Store, asks: ListChecks, coins: Coins },
  filters: { needs: TriangleAlert, open: ShoppingBag, mine: Bike, delivered: PackageCheck, cancelled: CircleX, all: ListChecks },
  stage: { store: Store, answer: Megaphone, runner: Bike, door: Banknote, checking: Clock, moving: Truck, counter: Receipt, other: Clock, closed: Receipt },
  place: MapPin,
};

/** A tinted square with an icon in it. tone: act | look | good | info | accent */
export function IconTile({ icon: I, tone = 'accent', size = 18, className = '' }) {
  return <span className={`pi-tile ${tone} ${className}`} aria-hidden="true"><I size={size} strokeWidth={2}/></span>;
}

const HUES = [210, 152, 32, 268, 190, 340, 96, 12];
/** A store's picture, or its initials on a colour of its own when it has none. */
export function StoreMark({ name = '', image = '', size = 36 }) {
  const [bad, setBad] = React.useState(false);
  const words = String(name).replace(/[^A-Za-z0-9' ]/g, ' ').split(/\s+/).filter(Boolean);
  const initials = (words.length > 1 ? words[0][0] + words[1][0] : (words[0] || '?').slice(0, 2)).toUpperCase();
  const hue = HUES[[...String(name)].reduce((t, c) => t + c.charCodeAt(0), 0) % HUES.length];
  return image && !bad
    ? <img className="pi-store" src={image} alt="" width={size} height={size} style={{ width: size, height: size }} onError={() => setBad(true)} loading="lazy"/>
    : <span className="pi-store pi-initials" style={{ width: size, height: size, '--h': hue }} aria-hidden="true">{initials}</span>;
}
