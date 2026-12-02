import { Inject, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { compile, type TemplateDelegate } from 'handlebars';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Transporter } from 'nodemailer';

export const MAIL_TRANSPORTER = 'MAIL_TRANSPORTER';

interface OtpTemplateContext {
	otpCode: string;
	imageUrl?: string;
}

export interface OrderEmailAttachment {
	filename: string;
	content: Buffer | string;
	encoding?: string;
}

export interface OrderEmailContext {
	customerName: string;
	orderNumber: string;
	items: Array<{
		productName: string;
		quantity: number;
		unitPrice: number;
		lineTotal: number;
	}>;
	subtotal: number;
	tax: number;
	total: number;
	invoicePending: boolean;
	invoiceNumber?: string;
}

@Injectable()
export class MailService {
	private readonly logger = new Logger(MailService.name);
	private readonly otpTemplate: TemplateDelegate<OtpTemplateContext>;
	private readonly orderConfirmationTemplate: TemplateDelegate<OrderEmailContext>;

	constructor(
		@Inject(MAIL_TRANSPORTER) private readonly transporter: Transporter | null,
		private readonly configService: ConfigService,
	) {
		const templatePath = join(__dirname, 'templates', 'otp.hbs');
		this.otpTemplate = compile<OtpTemplateContext>(
			readFileSync(templatePath, 'utf8'),
		);
		const orderTemplatePath = join(
			__dirname,
			'templates',
			'order-confirmation.hbs',
		);
		this.orderConfirmationTemplate = compile<OrderEmailContext>(
			readFileSync(orderTemplatePath, 'utf8'),
		);
	}

	async sendOrderConfirmationEmail(
		email: string,
		context: OrderEmailContext,
		attachments?: Array<OrderEmailAttachment>,
	): Promise<void> {
		if (this.configService.get<string>('MAIL_MODE', 'smtp') === 'simulation') {
			if (this.configService.get<string>('NODE_ENV') !== 'development') {
				throw new Error(
					'No se permite simular el envío de confirmaciones fuera de development.',
				);
			}

			this.logger.warn(
				`[PEDIDO SIMULADO] Destinatario: ${email} | Orden: ${context.orderNumber}`,
			);
			return;
		}

		if (!this.transporter) {
			throw new Error('El transporte SMTP no está configurado.');
		}

		const html = this.orderConfirmationTemplate(context);
		const itemText = context.items
			.map(
				(item) =>
					`${item.productName} x ${item.quantity}: $${item.lineTotal.toFixed(2)}`,
			)
			.join('\n');

		try {
			const result = await this.transporter.sendMail({
				from: this.configService.getOrThrow<string>('MAIL_FROM'),
				to: email,
				subject: `Confirmación del pedido ${context.orderNumber}`,
				text: [
					`Hola ${context.customerName},`,
					`Tu pedido ${context.orderNumber} fue recibido.`,
					itemText,
					`Total pagado: $${context.total.toFixed(2)}`,
					context.invoicePending
						? 'La factura PDF está en proceso de generación y se enviará más tarde.'
						: 'La factura PDF está adjunta a este correo.',
				].join('\n\n'),
				html,
				attachments,
			});

			this.logger.log(
				`Correo de confirmación enviado. Message ID: ${result.messageId}`,
			);
		} catch (error) {
			this.logger.error(
				'No fue posible enviar el correo de confirmación del pedido.',
				error instanceof Error ? error.stack : undefined,
			);
			throw error;
		}
	}

	async sentOtpEmail(email: string, otpCode: string): Promise<void> {
		if (this.configService.get<string>('MAIL_MODE', 'smtp') === 'simulation') {
			if (this.configService.get<string>('NODE_ENV') !== 'development') {
				throw new Error(
					'No se permite simular el envío OTP fuera de development.',
				);
			}

			this.logger.warn(
				`[OTP SIMULADO] Destinatario: ${email} | Código: ${otpCode}`,
			);
			return;
		}

		if (!this.transporter) {
			throw new Error('El transporte SMTP no está configurado.');
		}

		const imageUrl = this.configService.get<string>('MAIL_IMAGE_URL')?.trim();

		if (imageUrl) {
			let parsedImageUrl: URL;
			try {
				parsedImageUrl = new URL(imageUrl);
			} catch {
				throw new Error('MAIL_IMAGE_URL debe ser una URL HTTPS válida.');
			}

			if (parsedImageUrl.protocol !== 'https:') {
				throw new Error('MAIL_IMAGE_URL debe usar HTTPS.');
			}
		}

		const html = this.otpTemplate({ otpCode, imageUrl });

		try {
			const result = await this.transporter.sendMail({
				from: this.configService.getOrThrow<string>('MAIL_FROM'),
				to: email,
				subject: 'Código de inicio de sesión',
				text: `Tu código temporal para iniciar sesión es: ${otpCode}`,
				html,
			});

			this.logger.log(`Correo OTP enviado. Message ID: ${result.messageId}`);
		} catch (error) {
			this.logger.error(
				'No fue posible enviar el correo OTP.',
				error instanceof Error ? error.stack : undefined,
			);
			throw error;
		}
	}
}
