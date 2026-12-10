import { Injectable } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { DatabaseService } from '../database/database.service.js';
import { orders, users } from '../database/schema/index.js';

@Injectable()
export class CustomersService {
  constructor(private readonly database: DatabaseService) {}

  async listCustomers() {
    const [customerRows, orderRows] = await Promise.all([
      this.database.db
        .select({
          id: users.id,
          name: users.name,
          email: users.email,
          createdAt: users.createdAt,
        })
        .from(users)
        .where(eq(users.role, 'customer')),
      this.database.db.select().from(orders),
    ]);

    return customerRows.map((c) => {
      const custOrders = orderRows.filter((o) => o.userId === c.id || o.customerEmail === c.email);
      const totalSpentPaise = custOrders
        .filter((o) => o.paymentStatus === 'paid')
        .reduce((sum, o) => sum + o.totalPaise, 0);
      return {
        ...c,
        ordersCount: custOrders.length,
        totalSpentPaise,
      };
    });
  }
}
