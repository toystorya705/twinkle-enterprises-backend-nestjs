import { IsEmail, IsOptional, IsString, Matches } from 'class-validator';

export class UpdateBusinessSettingsDto {
  @IsOptional() @IsString()
  businessName?: string | null;
  @IsOptional() @IsString()
  companyName?: string | null;
  @IsOptional() @IsEmail()
  email?: string | null;
  @IsOptional() @IsString() @Matches(/^\+?[0-9 ()-]{7,20}$/)
  phone?: string | null;
  @IsOptional() @IsString() @Matches(/^\+?[0-9 ()-]{7,20}$/)
  secondaryPhone?: string | null;
  @IsOptional() @IsString()
  businessAddress?: string | null;
  @IsOptional() @IsString()
  city?: string | null;
  @IsOptional() @IsString()
  state?: string | null;
  @IsOptional() @IsString()
  pinCode?: string | null;
  @IsOptional() @IsString() @Matches(/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/i)
  gstin?: string | null;
  @IsOptional() @IsString()
  accountHolderName?: string | null;
  @IsOptional() @IsString()
  bankName?: string | null;
  @IsOptional() @IsString()
  branchName?: string | null;
  @IsOptional() @IsString()
  accountNumber?: string | null;
  @IsOptional() @IsString() @Matches(/^[A-Z]{4}0[A-Z0-9]{6}$/i)
  ifscCode?: string | null;
  @IsOptional() @IsString()
  companyLogoRef?: string | null;
  @IsOptional() @IsString()
  companyLogoUrl?: string | null;
  @IsOptional() @IsString()
  authorizedSignatureRef?: string | null;
  @IsOptional() @IsString()
  authorizedSignatureUrl?: string | null;
}
