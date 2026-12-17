export interface ApprovedCategorySeed {
  id: string;
  slug: string;
  name: string;
  descriptor: string;
  description: string;
  imageSrc: string;
  sortOrder: number;
  subcategories: string[];
}

export function slugifyCategory(input: string): string {
  return input
    .toLowerCase()
    .replace(/&/g, ' ')
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');
}

/**
 * Approved ShopVerse 13-parent, 153-subcategory hierarchy.
 * Existing parent IDs (cat-electronics, cat-home, cat-beauty, cat-sports, cat-fashion)
 * and existing cat-toys ID (now Toys & Games subcategory) are preserved.
 */
export const APPROVED_CATEGORY_HIERARCHY: ApprovedCategorySeed[] = [
  {
    id: 'cat-electronics',
    slug: 'electronics-gadgets',
    name: 'Electronics & Gadgets',
    descriptor: 'Mobile, Audio, Cameras & Smart Tech',
    description:
      'Shop smartphones, cameras, speakers, projectors, home theater, and everyday electronic accessories.',
    imageSrc: '/images/categories/electronics-gadgets.jpg',
    sortOrder: 0,
    subcategories: [
      'Mobile Phones & Accessories',
      'Mobile Holders',
      'Cameras & Photography',
      'Camera & Security',
      'Photo & Video Accessories',
      'Photo Studio & Lighting',
      'Projectors',
      'Home Theater',
      'TV & Video',
      'Speakers',
      'Tripods',
      'Portable Thermal Printers',
      'Calculators',
      'Office Electronics',
      'Electronic Accessories',
      'Bulbs & Indicators',
    ],
  },
  {
    id: 'cat-computers-office',
    slug: 'computers-office-equipment',
    name: 'Computers & Office Equipment',
    descriptor: 'Laptops, Printers, Inks & Office Supplies',
    description:
      'Computers, printers, inks, paper products, and essential office equipment for work and study.',
    imageSrc: '/images/categories/computers-office-equipment.jpg',
    sortOrder: 1,
    subcategories: [
      'Computers & Accessories',
      'Printers',
      'Inks & Accessories',
      'Office Equipment',
      'Office Supplies',
      'Office Paper Products',
      'Office Equipment Cleaners',
    ],
  },
  {
    id: 'cat-home-kitchen',
    slug: 'home-kitchen',
    name: 'Home & Kitchen',
    descriptor: 'Appliances, Cookware, Coffee & Home Comfort',
    description:
      'Kitchen appliances, dining tools, coffee & tea gear, food storage, fans, heaters, and garment care.',
    imageSrc: '/images/categories/home-kitchen.jpg',
    sortOrder: 2,
    subcategories: [
      'Kitchen & Dining',
      'Kitchen Appliances',
      'Kitchen Tools',
      'Kitchen & Bath Fixtures',
      'Kitchen Containers',
      'Food Preparation Equipment',
      'Oil Sprayers & Dispensers',
      'Spice Mills & Grinders',
      'Seasoning & Spice Dispensers',
      'Garlic Presses',
      'Grating & Slicing Tools',
      'Peeling Tools',
      'Knife Sharpeners',
      'Coffee & Tea',
      'Tea & Espresso',
      'Milk Frothers',
      'Coffee Cups & Mugs',
      'Kettles',
      'Thermos & Vacuum Flasks',
      'Water Bottles',
      'Lunch Boxes',
      'Food Service Equipment Supplies',
      'Food Containers',
      'Electric Heaters',
      'Table Fans',
      'Mini Air Coolers & Fans',
      'Washing Machines',
      'Juicers & Grinders',
      'Water Dispensers',
      'Garment Steamers',
    ],
  },
  {
    id: 'cat-home',
    slug: 'home-decor-lighting',
    name: 'Home Decor & Lighting',
    descriptor: 'Room Decor, LED Lamps, Clocks & Lighting',
    description:
      'Indoor lighting, table lamps, night lights, room decor, clocks, and inflatable air beds.',
    imageSrc: '/images/categories/home-decor-lighting.jpg',
    sortOrder: 3,
    subcategories: [
      'Room Decor',
      'Indoor Lighting',
      'Specialty Lighting',
      'Lighting Assemblies & Components',
      'LED Lamps & Lights',
      'Table Lamps',
      'Night Lights',
      'Clocks',
      'Inflatable Air Beds',
    ],
  },
  {
    id: 'cat-cleaning-household',
    slug: 'cleaning-household-supplies',
    name: 'Cleaning & Household Supplies',
    descriptor: 'Mops, Steam Cleaners, Bath & Care Tools',
    description:
      'Mops, brooms, steam and window cleaners, clothes care, bathroom accessories, and spray guns.',
    imageSrc: '/images/categories/cleaning-household-supplies.jpg',
    sortOrder: 4,
    subcategories: [
      'Cleaning Supplies',
      'Cleaning Tools',
      'Brooms & Brushes',
      'Dusters',
      'Mops',
      'Wet & Dry Mops',
      'Steam & Window Cleaners',
      'Clothes Care',
      'Interior Care',
      'Bathroom Accessories',
      'Bathroom & Tile Cleaning',
      'Water Faucets',
      'Hose Nozzles',
      'Water Spray Guns',
    ],
  },
  {
    id: 'cat-beauty',
    slug: 'beauty-personal-care',
    name: 'Beauty & Personal Care',
    descriptor: 'Hair Care, Grooming, Massagers & Health',
    description:
      'Beauty products, hair styling tools, trimmers, personal care appliances, massagers, and health care.',
    imageSrc: '/images/categories/beauty-personal-care.jpg',
    sortOrder: 5,
    subcategories: [
      'Beauty Products',
      'Personal Care',
      'Hair Care',
      'Hair Brushes',
      'Hair Clippers & Accessories',
      'Hair Cutting Tools',
      'Hair Trimmers & Shavers',
      'Hair Straighteners & Curlers',
      'Styling Tools',
      'Grooming',
      'Personal Care Appliances',
      'Ear Care',
      'Foot Care',
      'Massage & Relaxation',
      'Electric Foot Massagers',
      'Electric Handheld Massagers',
      'Body Massagers',
      'Massage Stones',
      'Manual Massage Tools',
      'Health Care',
      'Professional Medical Supplies',
    ],
  },
  {
    id: 'cat-sports',
    slug: 'sports-fitness',
    name: 'Sports & Fitness',
    descriptor: 'Gym, Strength Training, Mats & Scales',
    description:
      'Sports gear, gym and strength equipment, exercise wheels, mats, nets, and digital weight scales.',
    imageSrc: '/images/categories/sports-fitness.jpg',
    sortOrder: 6,
    subcategories: [
      'Sports',
      'Exercise & Fitness',
      'Gym',
      'Exercise Equipment',
      'Exercise Wheels',
      'Strength Training Equipment',
      'Grip Strengtheners',
      'Nets',
      'Mats',
      'Weight Machines',
      'Digital Weight Scales',
    ],
  },
  {
    id: 'cat-automobile-motorbike',
    slug: 'automobile-motorbike',
    name: 'Automobile & Motorbike',
    descriptor: 'Car Care, Vacuums & Motorbike Accessories',
    description:
      'Automobile and motorbike accessories, car care essentials, car vacuums, and RC vehicles.',
    imageSrc: '/images/categories/automobile-motorbike.jpg',
    sortOrder: 7,
    subcategories: [
      'Automobile Accessories',
      'Car & Motorbike Accessories',
      'Car Care',
      'Car Products',
      'Car Vacuums',
      'Remote & App-Controlled Vehicles',
    ],
  },
  {
    id: 'cat-fashion',
    slug: 'fashion-bags-travel',
    name: 'Fashion, Bags & Travel',
    descriptor: 'Bags, Luggage, Rainwear & Shoe Care',
    description:
      'Bags, luggage and travel accessories, rainwear, umbrellas, shoe care, and hot bags.',
    imageSrc: '/images/categories/fashion-bags-travel.jpg',
    sortOrder: 8,
    subcategories: [
      'Bags',
      'Luggage Accessories',
      'Travel Accessories',
      'Rainwear',
      'Umbrellas',
      'Shoe Care & Accessories',
      'Shoe Pads',
      'Hot Bags',
    ],
  },
  {
    id: 'cat-jewellery-accessories',
    slug: 'jewellery-accessories',
    name: 'Jewellery & Accessories',
    descriptor: 'Jewellery, Beading & Jewellery Boxes',
    description:
      'Jewellery pieces, beading and jewellery making supplies, bead assortments, and jewellery care.',
    imageSrc: '/images/categories/jewellery-accessories.jpg',
    sortOrder: 9,
    subcategories: [
      'Jewellery',
      'Beading & Jewellery Making',
      'Beads & Bead Assortments',
      'Jewellery Boxes & Care',
    ],
  },
  {
    id: 'cat-baby-kids-toys',
    slug: 'baby-kids-toys',
    name: 'Baby, Kids & Toys',
    descriptor: 'Baby Care, Early Learning, Toys & Gifts',
    description:
      'Baby care, kids products, early learning, toys & games, soft toys, children’s books, and gifts.',
    imageSrc: '/images/categories/baby-kids-toys.jpg',
    sortOrder: 10,
    subcategories: [
      'Baby Products',
      'Baby Care',
      'Kids Products',
      'Early Learning',
      'Toys & Games',
      'Remote & App-Controlled Toys',
      'Soft Toys',
      'Stuffed Animals',
      "Children's Books",
      'Gift Products',
    ],
  },
  {
    id: 'cat-books-stationery',
    slug: 'books-stationery-education',
    name: 'Books, Stationery & Education',
    descriptor: 'Books, School Supplies, Pens & Craft',
    description:
      'Books, book covers, school supplies, stationery, writing instruments, adhesives, and learning tools.',
    imageSrc: '/images/categories/books-stationery-education.jpg',
    sortOrder: 11,
    subcategories: [
      'Books',
      'Book Covers',
      'School Supplies',
      'Stationery',
      'Paper Products',
      'Pens',
      'Pencils & Writing Supplies',
      'Markers & Highlighters',
      'Glue',
      'Self-Adhesive Tape',
      'Craft Materials',
      'Learning & Education',
    ],
  },
  {
    id: 'cat-sewing-craft',
    slug: 'sewing-craft-equipment',
    name: 'Sewing & Craft Equipment',
    descriptor: 'Sewing Machines, Embroidery & Craft Tools',
    description:
      'Sewing machines, sewing and embroidery accessories, choppers, and lighters.',
    imageSrc: '/images/categories/sewing-craft-equipment.jpg',
    sortOrder: 12,
    subcategories: [
      'Sewing Machines',
      'Sewing Machines & Accessories',
      'Sewing & Embroidery Machines',
      'Choppers',
      'Lighters',
    ],
  },
];

export const LEGACY_TO_APPROVED_PRODUCT_MAP: Record<
  string,
  { parentSlug: string; subcategoryName: string }
> = {
  'prod-1': { parentSlug: 'electronics-gadgets', subcategoryName: 'Electronic Accessories' },
  'prod-2': { parentSlug: 'electronics-gadgets', subcategoryName: 'Electronic Accessories' },
  'prod-3': { parentSlug: 'fashion-bags-travel', subcategoryName: 'Bags' },
  'prod-4': { parentSlug: 'home-decor-lighting', subcategoryName: 'LED Lamps & Lights' },
  'prod-5': { parentSlug: 'electronics-gadgets', subcategoryName: 'Speakers' },
  'prod-6': { parentSlug: 'electronics-gadgets', subcategoryName: 'Cameras & Photography' },
  'prod-7': { parentSlug: 'electronics-gadgets', subcategoryName: 'Electronic Accessories' },
  'prod-8': { parentSlug: 'computers-office-equipment', subcategoryName: 'Computers & Accessories' },
  'prod-9': { parentSlug: 'fashion-bags-travel', subcategoryName: 'Shoe Care & Accessories' },
  'prod-10': { parentSlug: 'beauty-personal-care', subcategoryName: 'Beauty Products' },
  'prod-11': { parentSlug: 'home-decor-lighting', subcategoryName: 'Room Decor' },
  'prod-12': { parentSlug: 'sports-fitness', subcategoryName: 'Sports' },
};
