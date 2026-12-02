import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DataSource, MoreThanOrEqual } from 'typeorm';
import { randomUUID } from 'node:crypto';
import { Producto } from '../productos/entities/producto.entity';
import { MailService } from '../mail/mail.service';
import { CreateOrderDto } from './dto/create-order.dto';

interface PricedOrderItem {
  productId: number;
  productName: string;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
}

export interface Order {
  orderNumber: string;
  customerName: string;
  customerEmail: string;
  items: PricedOrderItem[];
  subtotal: number;
  tax: number;
  total: number;
  createdAt: Date;
  invoiceStatus: 'GENERATED' | 'PENDING_MICROSERVICE';
  invoiceNumber?: string;
}

interface InvoiceResponse {
  invoiceNumber: string;
  fileName: string;
  pdfBase64: string;
}

function isInvoiceResponse(value: unknown): value is InvoiceResponse {
  if (!value || typeof value !== 'object') {
    return false;
  }

  const invoice = value as Record<string, unknown>;
  return (
    typeof invoice.invoiceNumber === 'string' &&
    invoice.invoiceNumber.length > 0 &&
    typeof invoice.fileName === 'string' &&
    invoice.fileName.length > 0 &&
    typeof invoice.pdfBase64 === 'string' &&
    invoice.pdfBase64.length > 0
  );
}

function roundCurrency(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

@Injectable()
export class OrdersService {
  private readonly logger = new Logger(OrdersService.name);
  private readonly orders: Order[] = [];

  constructor(
    private readonly dataSource: DataSource,
    private readonly mailService: MailService,
    private readonly configService: ConfigService,
  ) {}

  findAll(): Order[] {
    return this.orders.map((order) => ({
      ...order,
      items: order.items.map((item) => ({ ...item })),
    }));
  }

  async create(createOrderDto: CreateOrderDto): Promise<Order> {
    const quantitiesByProduct = new Map<number, number>();
    for (const item of createOrderDto.items) {
      quantitiesByProduct.set(
        item.productId,
        (quantitiesByProduct.get(item.productId) ?? 0) + item.quantity,
      );
    }

    const products = await this.dataSource.transaction(async (manager) => {
      const repository = manager.getRepository(Producto);
      const foundProducts = new Map<number, Producto>();

      for (const productId of quantitiesByProduct.keys()) {
        const product = await repository.findOne({ where: { id: productId } });
        if (!product) {
          throw new NotFoundException(
            `Producto con ID ${productId} no encontrado`,
          );
        }

        const requestedQuantity = quantitiesByProduct.get(productId)!;
        if (product.stock < requestedQuantity) {
          throw new BadRequestException(
            `Stock insuficiente para el producto ${product.nombre}`,
          );
        }
        foundProducts.set(productId, product);
      }

      for (const [productId, quantity] of quantitiesByProduct) {
        const result = await repository.update(
          { id: productId, stock: MoreThanOrEqual(quantity) },
          { stock: () => `stock - ${quantity}` },
        );
        if (result.affected !== 1) {
          throw new BadRequestException(
            `Stock insuficiente para el producto ${foundProducts.get(productId)!.nombre}`,
          );
        }
      }

      return foundProducts;
    });

    const items: PricedOrderItem[] = createOrderDto.items.map((item) => {
      const product = products.get(item.productId)!;
      const unitPrice = Number(product.precio);
      return {
        productId: product.id,
        productName: product.nombre,
        quantity: item.quantity,
        unitPrice,
        lineTotal: roundCurrency(unitPrice * item.quantity),
      };
    });
    const subtotal = roundCurrency(
      items.reduce((sum, item) => sum + item.lineTotal, 0),
    );
    const tax = 0;
    const order: Order = {
      orderNumber: `ORD-${randomUUID()}`,
      customerName: createOrderDto.customerName,
      customerEmail: createOrderDto.customerEmail,
      items,
      subtotal,
      tax,
      total: roundCurrency(subtotal + tax),
      createdAt: new Date(),
      invoiceStatus: 'PENDING_MICROSERVICE',
    };

    let invoice: InvoiceResponse | undefined;
    let pdf: Buffer | undefined;
    try {
      const serviceUrl = this.configService.get<string>(
        'INVOICE_SERVICE_URL',
        'http://localhost:4000',
      );
      const response = await fetch(
        `${serviceUrl.replace(/\/+$/, '')}/api/invoices/generate`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            orderNumber: order.orderNumber,
            customerName: order.customerName,
            customerEmail: order.customerEmail,
            items: order.items,
            subtotal: order.subtotal,
            tax: order.tax,
            total: order.total,
            createdAt: order.createdAt,
          }),
          signal: AbortSignal.timeout(20_000),
        },
      );

      if (!response.ok) {
        throw new Error(
          `El microservicio de facturas respondió HTTP ${response.status}.`,
        );
      }

      const body: unknown = await response.json();
      if (!isInvoiceResponse(body)) {
        throw new Error('Respuesta inválida del microservicio de facturas.');
      }

      const decodedPdf = Buffer.from(body.pdfBase64, 'base64');
      if (decodedPdf.subarray(0, 5).toString() !== '%PDF-') {
        throw new Error('El microservicio no devolvió un PDF válido.');
      }

      invoice = body;
      pdf = decodedPdf;
      order.invoiceStatus = 'GENERATED';
      order.invoiceNumber = body.invoiceNumber;
    } catch (error) {
      this.logger.warn(
        `No se pudo generar la factura del pedido ${order.orderNumber}; se enviará más tarde. ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }

    this.orders.push(order);
    await this.mailService.sendOrderConfirmationEmail(
      order.customerEmail,
      {
        customerName: order.customerName,
        orderNumber: order.orderNumber,
        items: order.items,
        subtotal: order.subtotal,
        tax: order.tax,
        total: order.total,
        invoicePending: !invoice,
        invoiceNumber: invoice?.invoiceNumber,
      },
      invoice && pdf
        ? [{ filename: invoice.fileName, content: pdf }]
        : undefined,
    );

    return { ...order, items: order.items.map((item) => ({ ...item })) };
  }
}
