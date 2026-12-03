import { ConflictException, Injectable } from '@nestjs/common';
import { CreateUsuarioDto } from './dto/create-usuario.dto';
import { UsuarioEntity } from './entities/usuario.entity';
import { LessThan, MoreThan, Repository } from 'typeorm';
import { InjectRepository } from '@nestjs/typeorm';
import { RolService } from 'src/rol/rol.service';
import { RolEntity } from 'src/rol/entities/rol.entity';
import { RoleId } from '../auth/authorization/role-id.enum';

@Injectable()
export class UsuariosService {

    constructor(
        @InjectRepository(UsuarioEntity)
        private readonly usuariosRepository: Repository<UsuarioEntity>,
        private readonly rolService: RolService
    ) {}

    async findByEmail(email: string, includePassword = false): Promise<UsuarioEntity | null>{
        if(includePassword) {
            return await this.usuariosRepository.createQueryBuilder('usuario')
            .addSelect('usuario.password')
            .leftJoinAndSelect('usuario.rol', 'rol')
            .where('usuario.email = :email', {email})
            .getOne()
        }
        return await this.usuariosRepository.findOne({
            where: {email}
        });
    }

    async findOne(id: number): Promise<UsuarioEntity | null> {
        return this.usuariosRepository.findOne({
            where: { id },
        });
    }

    async create(createUsuarioDto: CreateUsuarioDto) {
        const userExists = await this.usuariosRepository.findOne({ where: { email: createUsuarioDto.email } });
        if (userExists) {
            throw new ConflictException(`El email ${createUsuarioDto.email} ya está registrado`);
        }

        //Asignar rol al usuario
        const rolId = createUsuarioDto.rolId;
        const rol = await this.rolService.findOne(rolId);
        if (!rol) {
            throw new ConflictException(`El rol con ID ${rolId} no existe`);
        }

        //Crear el usuario con el rol asignado
        const newUser = this.usuariosRepository.create({
            ...createUsuarioDto,
            rol: rol
        });

        const userSaved = await this.usuariosRepository.save(newUser);

        //Omitir la contraseña en la respuesta
        const { password, ...userWithoutPassword } = userSaved;
        void password;

        return {
            mesage: 'Usuario creado exitosamente',
            user: userWithoutPassword
        }

        
    }

    async createInitialAdmin(createUsuarioDto: CreateUsuarioDto) {
        return this.usuariosRepository.manager.transaction(async (manager) => {
            const rolesRepository = manager.getRepository(RolEntity);
            const adminRole = await rolesRepository.findOne({
                where: { id: RoleId.ADMIN },
                lock: { mode: 'pessimistic_write' },
            });

            if (!adminRole) {
                throw new ConflictException('El rol administrador no existe');
            }

            const repository = manager.getRepository(UsuarioEntity);
            const existingAdmin = await repository.findOne({
                where: { rolId: RoleId.ADMIN },
            });

            if (existingAdmin) {
                throw new ConflictException(
                    'Ya existe un administrador; el bootstrap ya fue utilizado.',
                );
            }

            const userExists = await repository.findOne({
                where: { email: createUsuarioDto.email },
            });
            if (userExists) {
                throw new ConflictException(
                    `El email ${createUsuarioDto.email} ya está registrado`,
                );
            }

            const newUser = repository.create({
                ...createUsuarioDto,
                rol: adminRole,
            });
            const userSaved = await repository.save(newUser);
            const { password, ...userWithoutPassword } = userSaved;
            void password;

            return {
                mesage: 'Usuario creado exitosamente',
                user: userWithoutPassword,
            };
        });
    }

    //1. Guardar el codigo OTP y la fecha de expiración en la base de datos
    async saveOtpCode(userId: number, otpCode: string, otpExpiresAt: Date): Promise<void> {
        await this.usuariosRepository.update(userId, { 
            otpCode, 
            otpExpiresAt,
            otpAttempts: 0,
        });
    }

    //2. Limpiar el codigo una vez verificado o expirado
    async clearOtpCode(userId: number): Promise<void> {
        await this.usuariosRepository.update(userId, {
            otpCode: null,
            otpExpiresAt: null,
            otpAttempts: 0,
        });
    }

    async consumeOtpCode(
        userId: number,
        otpCodeHash: string,
        now: Date,
        maxAttempts: number
    ): Promise<boolean> {
        const result = await this.usuariosRepository.update(
            {
                id: userId,
                otpCode: otpCodeHash,
                otpExpiresAt: MoreThan(now),
                otpAttempts: LessThan(maxAttempts),
            },
            {
                otpCode: null,
                otpExpiresAt: null,
                otpAttempts: 0,
            }
        );

        return (result.affected ?? 0) > 0;
    }

    async incrementOtpAttempts(
        userId: number,
        otpCodeHash: string,
        now: Date,
        maxAttempts: number
    ): Promise<boolean> {
        const result = await this.usuariosRepository
            .createQueryBuilder()
            .update(UsuarioEntity)
            .set({ otpAttempts: () => 'otpAttempts + 1' })
            .where('id = :userId', { userId })
            .andWhere('otpCode = :otpCodeHash', { otpCodeHash })
            .andWhere('otpExpiresAt > :now', { now })
            .andWhere('otpAttempts < :maxAttempts', { maxAttempts })
            .execute();

        return (result.affected ?? 0) > 0;
    }

    async updatePasswordWithOtp(
        email: string,
        otpCodeHash: string,
        password: string,
        now: Date,
        maxAttempts: number
    ): Promise<boolean> {
        const result = await this.usuariosRepository.update(
            {
                email,
                otpCode: otpCodeHash,
                otpExpiresAt: MoreThan(now),
                otpAttempts: LessThan(maxAttempts),
            },
            {
                password,
                otpCode: null,
                otpExpiresAt: null,
                otpAttempts: 0,
            }
        );

        return (result.affected ?? 0) > 0;
    }
}