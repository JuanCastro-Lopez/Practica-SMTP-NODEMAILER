import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Headers,
  Post,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiBody,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiHeader,
  ApiOkResponse,
  ApiOperation,
  ApiUnauthorizedResponse,
  ApiTags,
} from '@nestjs/swagger';
import { AuthService } from './auth.service';
import { RegisterDto } from './dto/register.dto';
import { LoginDto } from './dto/login.dto';
import { LoginOtpDto } from './dto/login-otp.dto';
import { solicitudOTPDto } from './dto/solicitarOTP.dto';
import { RestablecerPasswordOtpDto } from './dto/restablecer-password-otp.dto';
import { JwtAuthGuard } from './guards/jwt-auth.guard';
import { UsuarioEntity } from 'src/usuarios/entities/usuario.entity';
import { GetUser } from './decorators/get-user.decorator';

@Controller('auth')
@ApiTags('Auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Post('register')
  @ApiOperation({ summary: 'Registrar un usuario' })
  @ApiCreatedResponse({
    description: 'El usuario fue registrado exitosamente.',
  })
  @ApiBadRequestResponse({ description: 'Los datos enviados no son válidos.' })
  @ApiConflictResponse({
    description: 'El correo electrónico o el rol ya existe o no es válido.',
  })
  async register(@Body() registerDto: RegisterDto) {
    return this.authService.register(registerDto);
  }

  @Post('bootstrap-admin')
  @ApiOperation({
    summary: 'Crear el primer administrador usando un secreto de bootstrap',
    description:
      'Operación de un solo uso, útil para inicializar una base de datos remota. Configure BOOTSTRAP_ADMIN_SECRET (mínimo 32 caracteres) como secreto del servicio, envíelo en el header x-bootstrap-secret y elimínelo después de crear el administrador. No permite crear más administradores una vez inicializada la cuenta.',
  })
  @ApiHeader({
    name: 'x-bootstrap-secret',
    description: 'Secreto temporal de bootstrap configurado en el servidor.',
    required: true,
    schema: { type: 'string', format: 'password', minLength: 32 },
  })
  @ApiBody({ type: RegisterDto })
  @ApiCreatedResponse({ description: 'Administrador inicial creado.' })
  @ApiBadRequestResponse({ description: 'Los datos enviados no son válidos.' })
  @ApiConflictResponse({
    description: 'Ya existe un administrador o el correo está registrado.',
  })
  @ApiForbiddenResponse({
    description: 'El secreto es inválido o el bootstrap está desactivado.',
  })
  bootstrapAdmin(
    @Body() registerDto: RegisterDto,
    @Headers('x-bootstrap-secret') bootstrapSecret?: string,
  ) {
    return this.authService.bootstrapAdmin(registerDto, bootstrapSecret);
  }

  @Post('solicitar-otp')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Solicitar código OTP por correo electrónico' })
  @ApiOkResponse({ description: 'El código OTP fue enviado exitosamente.' })
  @ApiBadRequestResponse({ description: 'El correo electrónico no es válido.' })
  async solicitarOTP(@Body() solicitarOTPDto: solicitudOTPDto) {
    return this.authService.solicitarOTP(solicitarOTPDto);
  }

  @Post('restablecer-password')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Restablecer contraseña con un código OTP' })
  @ApiOkResponse({ description: 'La contraseña fue actualizada exitosamente.' })
  @ApiBadRequestResponse({ description: 'Los datos enviados no son válidos.' })
  @ApiUnauthorizedResponse({ description: 'El código OTP es inválido o ha expirado.' })
  async restablecerPassword(
    @Body() restablecerPasswordDto: RestablecerPasswordOtpDto,
  ) {
    return this.authService.restablecerPasswordConOTP(restablecerPasswordDto);
  }

  @Post('login')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Iniciar sesión' })
  @ApiBody({ type: LoginDto })
  @ApiOkResponse({
    description: 'Inicio de sesión exitoso.',
    schema: {
      example: {
        message: 'Inicio de Sesion exitoso',
        access_token: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...',
      },
    },
  })
  @ApiBadRequestResponse({ description: 'El correo o la contraseña no son válidos.' })
  @ApiUnauthorizedResponse({ description: 'Credenciales inválidas o cuenta inactiva.' })
  login(@Body() loginDto: LoginDto) {
    return this.authService.login(loginDto);
  }

  @Post('login-otp')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Iniciar sesión con código OTP' })
  @ApiBody({ type: LoginOtpDto })
  @ApiOkResponse({
    description: 'Inicio de sesión exitoso.',
    schema: {
      example: {
        message: 'Inicio de sesión exitoso',
        access_token: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...',
      },
    },
  })
  @ApiBadRequestResponse({ description: 'El correo o el código OTP no son válidos.' })
  @ApiUnauthorizedResponse({
    description: 'El código OTP es inválido, ha expirado o la cuenta no está activa.',
  })
  loginConOtp(@Body() loginOtpDto: LoginOtpDto) {
    return this.authService.loginConOtp(loginOtpDto);
  }

  @Get('perfil')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Consultar el perfil del usuario autenticado' })
  @ApiOkResponse({ description: 'Perfil del usuario autenticado.' })
  @ApiUnauthorizedResponse({ description: 'Falta un JWT válido.' })
  @ApiForbiddenResponse({ description: 'La cuenta no tiene acceso al recurso.' })
  getPerfil(@GetUser() usuario: UsuarioEntity) {
    return {
      message: 'Perfil del usuario autenticado con exito',
      user: usuario,
    };
  }
}
